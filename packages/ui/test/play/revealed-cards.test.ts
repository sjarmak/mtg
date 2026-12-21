// @vitest-environment jsdom
import { createElement as h } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { BASIC_LANDS, EXAMPLE_CARDS } from '@mtg/dsl';
import { botSeat, humanSeat, pendingDecision, scenario, seatState, simpleAgent } from '@mtg/kernel';
import type { GameEvent, GameSession, GameState, PlayerId } from '@mtg/kernel';
import { boardPosition } from '../../src/routes/play/position';
import { PlayView } from '../../src/routes/play/PlayView';
import { findInspected } from '../../src/routes/play/inspect';

afterEach(cleanup);

interface NodeLike {
  readonly textContent: string | null;
  getAttribute(name: string): string | null;
  querySelector(selector: string): NodeLike | null;
  querySelectorAll(selector: string): ArrayLike<NodeLike> & Iterable<NodeLike>;
}

const asNode = (value: unknown): NodeLike => value as NodeLike;
const NAMES = ['You', 'Bot'] as const;
const VIEWER = 0 as PlayerId;

const [PLAINS, ISLAND, SWAMP, MOUNTAIN, FOREST] = BASIC_LANDS;
const EXTRA_CARD = EXAMPLE_CARDS.find((card) => card.kind === 'creature' && card.name !== PLAINS!.name);
if (!PLAINS || !ISLAND || !SWAMP || !MOUNTAIN || !FOREST || !EXTRA_CARD) {
  throw new Error('missing basic lands or creature example card');
}

function makeSession(state: GameState, events: readonly GameEvent[]): GameSession {
  const pending = pendingDecision(state);
  if (pending === null) throw new Error('expected pending decision');
  return {
    seats: [humanSeat('You'), botSeat(simpleAgent('Bot'))],
    state,
    events,
    result: null,
    pending,
    choices: [],
    decisions: 0,
    beat: null,
    committed: null,
  };
}

describe('collapsible and inspectable Revealed cards strip', () => {
  it('projects only revealed opponent hand/library cards and never leaks hidden cards', () => {
    const { state } = scenario({
      hands: [[PLAINS], [ISLAND, MOUNTAIN, SWAMP]],
      libraries: [[FOREST], [EXTRA_CARD, FOREST]],
    });
    const oppHand = state.players[1].hand;
    const oppLib = state.players[1].library;
    const [revealedOid, hiddenOid1, hiddenOid2] = oppHand;
    const [topLibOid] = oppLib;

    const events: GameEvent[] = [
      { type: 'handRevealed', player: 1, oids: [revealedOid!] },
      { type: 'libraryTopRevealed', player: 1, oids: [topLibOid!] },
    ];

    const pos = boardPosition(state, VIEWER, NAMES, null, events);
    expect(pos.opponent.revealedCards?.cards.map((entry) => entry.card.name)).toEqual([
      ISLAND.name,
      EXTRA_CARD.name,
    ]);
    expect(pos.opponent.revealedCards?.cards.map((entry) => entry.source)).toEqual(['hand', 'library']);

    // Unrevealed cards in opponent hand must NEVER appear in revealedCards or findInspected.
    expect(pos.opponent.revealedCards?.cards.some((entry) => entry.key === hiddenOid1)).toBe(false);
    expect(pos.opponent.revealedCards?.cards.some((entry) => entry.key === hiddenOid2)).toBe(false);
    expect(findInspected(pos, hiddenOid1!)).toBeNull();
    expect(findInspected(pos, hiddenOid2!)).toBeNull();

    // After opponent shuffles their library, the previous library-top reveal is cleared,
    // while the revealed hand card remains visible.
    const afterShuffle = boardPosition(state, VIEWER, NAMES, null, [
      ...events,
      { type: 'libraryShuffled', player: 1, cards: oppLib.length },
    ]);
    expect(afterShuffle.opponent.revealedCards?.cards.map((entry) => entry.key)).toEqual([revealedOid]);

    // When a revealed hand card leaves opponent's hand, it drops out of Revealed cards.
    const afterCast = boardPosition(state, VIEWER, NAMES, null, [
      ...events,
      { type: 'zoneChanged', oid: revealedOid!, owner: 1, from: 'hand', to: 'stack' },
    ]);
    expect(afterCast.opponent.revealedCards?.cards.map((entry) => entry.key)).toEqual([topLibOid]);
  });

  it('never exposes concealed placeholders from seatState and surfaces pending revealed hand choices', () => {
    const { state } = scenario({
      hands: [[PLAINS], [ISLAND, MOUNTAIN]],
      libraries: [[FOREST], [SWAMP]],
    });
    const oppHand = state.players[1].hand;
    const revealedState: GameState = {
      ...state,
      pendingHandDiscard: {
        player: VIEWER,
        owner: 1,
        cards: [oppHand[0]!],
        choosable: [oppHand[0]!],
        count: 1,
        revealed: true,
        sourceOid: oppHand[0]!,
        controller: VIEWER,
        remaining: [],
        x: null,
        objectToGraveyard: null,
        tally: { exiled: 0, exiledPermanents: 0, damage: 0, lifeLost: 0 },
        deferredTriggers: [],
      },
    };
    const projected = seatState(revealedState, VIEWER, 'test-delivery');
    const pos = boardPosition(projected, VIEWER, NAMES);
    expect(pos.opponent.revealedCards?.cards.map((entry) => entry.card.name)).toEqual([ISLAND.name]);
    expect(pos.opponent.revealedCards?.cards.some((entry) => entry.card.name === MOUNTAIN.name)).toBe(false);
  });

  it('renders a collapsible Revealed cards (N) tray in PlayView and opens FullCardView on tap', () => {
    const { state } = scenario({
      hands: [[PLAINS], [EXTRA_CARD, MOUNTAIN]],
      libraries: [[FOREST], [SWAMP]],
    });
    const [revealedOid, hiddenOid] = state.players[1].hand;
    const events: GameEvent[] = [{ type: 'handRevealed', player: 1, oids: [revealedOid!] }];

    const { container } = render(
      h(PlayView, {
        session: makeSession(state, events),
        viewer: VIEWER,
        names: NAMES,
        onChoose: () => undefined,
      }),
    );

    const root = asNode(container);
    const toggle = screen.getByRole('button', { name: 'Revealed cards (1)' });
    expect(asNode(toggle).getAttribute('aria-expanded')).toBe('true');

    // Revealed card is visible; hidden card is completely absent from the table.
    const chip = screen.getByRole('button', { name: new RegExp(`Inspect ${EXTRA_CARD.name}`) });
    expect(chip).toBeTruthy();
    expect(root.textContent).not.toContain(MOUNTAIN.name);
    expect(root.querySelector(`[data-permanent-key="${String(hiddenOid)}"]`)).toBeNull();

    // Collapsing hides the drawer; re-expanding restores it.
    fireEvent.click(toggle);
    expect(asNode(toggle).getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('button', { name: new RegExp(`Inspect ${EXTRA_CARD.name}`) })).toBeNull();
    fireEvent.click(toggle);
    expect(asNode(toggle).getAttribute('aria-expanded')).toBe('true');

    // Tapping the revealed card opens FullCardView cleanly.
    const revealedBtn = screen.getByRole('button', { name: new RegExp(`Inspect ${EXTRA_CARD.name}`) });
    fireEvent.click(revealedBtn);
    expect(screen.getByRole('dialog', { name: `${EXTRA_CARD.name}, full card` })).toBeTruthy();
  });

  it('omits the Revealed cards strip when no opponent cards are revealed', () => {
    const { state } = scenario({
      hands: [[PLAINS], [EXTRA_CARD, MOUNTAIN]],
      libraries: [[FOREST], [SWAMP]],
    });
    render(
      h(PlayView, {
        session: makeSession(state, []),
        viewer: VIEWER,
        names: NAMES,
        onChoose: () => undefined,
      }),
    );
    expect(screen.queryByRole('button', { name: /Revealed cards/ })).toBeNull();
  });
});
