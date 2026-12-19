// @vitest-environment jsdom
/**
 * Every live play surface defaults to the strong bot (`botPolicy: 'strong'`,
 * `botThinks: true`, `strongBot`) across Native Constructed, Local Commander,
 * and Momir Basic, while honoring an explicit greedy preference when chosen.
 */
import { createElement as h } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { exampleCard, parseCard } from '@mtg/dsl';
import { botSeat, choose, createSession, humanSeat, type Action, type GameSession } from '@mtg/kernel';
import { strongBot } from '@mtg/sim/strong';
import type { UiRouter } from '../../src/app/router';
import type { CommanderTable } from '../../src/lab/commander-table';
import { CURATED_MOMIR_NAME, MOMIR_BASICS, MOMIR_DECK } from '../../src/lab/curated-momir';
import type { NativeConstructedInventory } from '../../src/lab/native-constructed';
import { CuratedMomirRoute } from '../../src/routes/play/CuratedMomirRoute';
import { dealNativeConstructedGame } from '../../src/routes/play/deal';
import * as liveGame from '../../src/routes/play/LiveGame';
import { LocalCommander } from '../../src/routes/play/LocalCommander';
import { writeOpponent } from '../../src/routes/play/opponent';
import type { PlayConfig } from '../../src/routes/play/use-session';
import { stageCuratedMomir } from '../../tools/stage-curated-momir';

const momirPool = stageCuratedMomir(process.cwd()).entries.map(({ card }) => card);

interface StoreLike {
  clear(): void;
}

function clearStore(): void {
  const store = (globalThis as { readonly localStorage?: StoreLike }).localStorage;
  store?.clear();
}

function commanderFixture(): CommanderTable {
  const plains = MOMIR_BASICS.find((card) => card.kind === 'land' && card.basicLandType === 'Plains')!;
  const mountain = MOMIR_BASICS.find((card) => card.kind === 'land' && card.basicLandType === 'Mountain')!;
  const whiteLeader = parseCard({
    ...exampleCard('slc-skywatch-sentinel'),
    supertypes: ['legendary'],
  });
  const redLeader = parseCard({
    ...exampleCard('slc-emberflow-raider'),
    supertypes: ['legendary'],
  });
  return {
    setCode: 'SLC',
    decks: [
      {
        id: 'white-cmd',
        name: whiteLeader.name,
        commander: whiteLeader,
        alternativeCommanders: [],
        cards: Array.from({ length: 99 }, () => plains),
      },
      {
        id: 'red-cmd',
        name: redLeader.name,
        commander: redLeader,
        alternativeCommanders: [],
        cards: Array.from({ length: 99 }, () => mountain),
      },
    ],
  };
}

function stubRouter(params: Readonly<Record<string, string>>): UiRouter {
  return {
    route: { mode: 'play', sub: 'commander', params },
    landing: 0,
    navigate: vi.fn(),
    goTo: vi.fn(),
    goToSub: vi.fn(),
    setParams: vi.fn(),
  };
}

function pickAction(session: GameSession, match: (action: Action) => boolean): GameSession {
  const index = session.pending!.options.findIndex(match);
  expect(index).toBeGreaterThanOrEqual(0);
  return choose(session, index);
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  clearStore();
});

describe('strong bot defaults across play modes', { timeout: 60_000 }, () => {
  it('defaults dealNativeConstructedGame to strongBot and allows explicit greedy for older checkpoints', () => {
    const land = exampleCard('slc-mountain');
    const creature = exampleCard('slc-emberflow-raider');
    const formatId = land.set.code.toLowerCase();
    const cards = new Map([land, creature].map((card) => [card.id, card]));
    const inventory: NativeConstructedInventory = {
      schemaVersion: 1,
      formats: [{ id: formatId, name: 'Fixture', origin: 'printed', startingLife: 20, decks: [] }],
    };
    const deck = {
      schemaVersion: 1 as const,
      formatId,
      name: 'Custom',
      slots: [
        { cardId: land.id, count: 56 },
        { cardId: creature.id, count: 4 },
      ],
    };

    const strong = dealNativeConstructedGame(inventory, cards, formatId, [deck, deck], 'native/strong');
    expect(strong.botPolicy).toBe('strong');
    expect(strong.botThinks).toBe(true);
    expect(strong.seats[1].kind).toBe('bot');

    const greedy = dealNativeConstructedGame(inventory, cards, formatId, [deck, deck], 'native/greedy', {
      opponent: 'greedy',
    });
    expect(greedy.botPolicy).toBe('greedy');
    expect(greedy.botThinks).toBeUndefined();
    expect(greedy.seats[1].kind).toBe('bot');
  });

  it('seats strongBot by default in LocalCommander and honors explicit greedy preference', () => {
    const table = commanderFixture();
    const captured: PlayConfig[] = [];
    vi.spyOn(liveGame, 'LiveGame').mockImplementation((props) => {
      captured.push(props.config);
      return h('div', { 'data-testid': 'live-game' });
    });

    const router = stubRouter({
      commander: table.decks[0]!.commander.id,
      seed: 'commander/default-strong',
    });
    render(h(LocalCommander, { table, router, artFor: () => null }));
    expect(captured).toHaveLength(1);
    expect(captured[0]?.botPolicy).toBe('strong');
    expect(captured[0]?.botThinks).toBe(true);
    expect(captured[0]?.seats[1].kind).toBe('bot');

    // Verify strongBot plays Commander turns legally with full 100-card knowledge.
    let session = createSession(captured[0]!.setup, captured[0]!.seats);
    for (let step = 0; step < 30 && session.result === null && session.pending !== null; step++) {
      session = pickAction(
        session,
        (action) =>
          action.type === 'keepHand' ||
          action.type === 'playLand' ||
          action.type === 'passPriority' ||
          action.type === 'discard' ||
          (action.type === 'declareAttackers' && action.attackers.length === 0) ||
          (action.type === 'declareBlockers' && action.blocks.length === 0),
      );
    }
    expect(session.state.turn.number).toBeGreaterThanOrEqual(2);
    expect(session.events.some((event) => event.type === 'landPlayed' && event.player === 1)).toBe(true);

    cleanup();
    writeOpponent('greedy');
    render(h(LocalCommander, { table, router, artFor: () => null }));
    expect(captured).toHaveLength(2);
    expect(captured[1]?.botPolicy).toBe('greedy');
    expect(captured[1]?.botThinks).toBeUndefined();
  });

  it('supports selecting among 3+ decks including explicit opponent deck selection', () => {
    const base = commanderFixture();
    const blueLeader = parseCard({
      ...exampleCard('slc-windrider-drake'),
      supertypes: ['legendary'],
    });
    const table: CommanderTable = {
      ...base,
      decks: [
        ...base.decks,
        {
          id: 'blue-cmd',
          name: 'First Flight',
          commander: blueLeader,
          alternativeCommanders: [],
          cards: base.decks[0]!.cards,
        },
      ],
    };
    const captured: PlayConfig[] = [];
    vi.spyOn(liveGame, 'LiveGame').mockImplementation((props) => {
      captured.push(props.config);
      return h('div', { 'data-testid': 'live-game' });
    });

    let currentParams: Record<string, string> = {};
    const router: UiRouter = {
      route: { mode: 'play', sub: 'commander', params: {} },
      setParams: (next: Readonly<Record<string, string>>) => {
        currentParams = { ...currentParams, ...next };
      },
      landing: {
        set: 'slc',
        source: 'commander:scd',
        sub: 'commander',
        navigate: vi.fn(),
        href: () => '#play/commander',
      },
    } as unknown as UiRouter;

    render(h(LocalCommander, { table, router, artFor: () => null, sourceStem: 'commander:scd' }));
    fireEvent.click(screen.getByRole('button', { name: 'First Flight' }));
    fireEvent.click(screen.getByRole('button', { name: `Play ${base.decks[0]!.commander.name}` }));
    expect(currentParams['source']).toBe('commander:scd');
    expect(currentParams['opponent']).toBe('blue-cmd');

    cleanup();
    const playRouter = stubRouter(currentParams);
    render(h(LocalCommander, { table, router: playRouter, artFor: () => null, sourceStem: 'commander:scd' }));
    expect(captured[0]?.setup.decks[1]?.name).toBe('First Flight');
  });

  it('seats strongBot by default in CuratedMomirRoute and honors explicit greedy preference', () => {
    const captured: PlayConfig[] = [];
    vi.spyOn(liveGame, 'LiveGame').mockImplementation((props) => {
      captured.push(props.config);
      return h('div', { 'data-testid': 'live-game' });
    });

    const routeProps = {
      cards: momirPool,
      name: CURATED_MOMIR_NAME,
      kind: 'compiled-momir' as const,
      artFor: () => null,
      sources: [],
      selected: 'compiled-momir',
      onSource: vi.fn(),
      opponent: 'bot' as const,
      onOpponent: vi.fn(),
    };

    render(h(CuratedMomirRoute, routeProps));
    fireEvent.click(screen.getByRole('button', { name: `Play ${CURATED_MOMIR_NAME}` }));
    expect(captured).toHaveLength(1);
    expect(captured[0]?.botPolicy).toBe('strong');
    expect(captured[0]?.botThinks).toBe(true);
    expect(captured[0]?.seats[1].kind).toBe('bot');

    cleanup();
    writeOpponent('greedy');
    render(h(CuratedMomirRoute, routeProps));
    fireEvent.click(screen.getByRole('button', { name: `Play ${CURATED_MOMIR_NAME}` }));
    expect(captured).toHaveLength(2);
    expect(captured[1]?.botPolicy).toBe('greedy');
    expect(captured[1]?.botThinks).toBeUndefined();
  });

  it('plays Momir Basic cleanly with strongBot: keeps 7, plays lands, and activates the Momir avatar', () => {
    const decks = [
      { name: 'You', cards: MOMIR_DECK },
      { name: 'Opponent', cards: MOMIR_DECK },
    ] as const;
    const bot = strongBot('Opponent', { ownDeck: MOMIR_DECK, opponentPool: MOMIR_DECK });
    let session = createSession({ seed: 'momir/strong-smoke', decks, momirPool }, [
      humanSeat('You'),
      botSeat(bot),
    ]);

    for (let step = 0; step < 120 && session.result === null && session.pending !== null; step++) {
      if (
        session.state.turn.number >= 6 &&
        session.events.some((event) => event.type === 'tokenCreated' && event.controller === 1)
      ) {
        break;
      }
      session = pickAction(
        session,
        (action) =>
          action.type === 'keepHand' ||
          action.type === 'playLand' ||
          action.type === 'passPriority' ||
          action.type === 'discard' ||
          (action.type === 'declareAttackers' && action.attackers.length === 0) ||
          (action.type === 'declareBlockers' && action.blocks.length === 0),
      );
    }

    // Bot kept its opening 7 without mulliganing away lands.
    expect(session.state.players[1].mulligans).toBe(0);
    // Bot played lands on its turns.
    expect(session.events.some((event) => event.type === 'landPlayed' && event.player === 1)).toBe(true);
    // Bot activated the Momir avatar and created creature tokens.
    expect(
      session.events.some(
        (event) =>
          event.type === 'abilityActivated' && event.player === 1 && event.source.startsWith('avatar-'),
      ),
    ).toBe(true);
    expect(session.events.some((event) => event.type === 'tokenCreated' && event.controller === 1)).toBe(
      true,
    );
  });
});
