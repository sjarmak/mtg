// @vitest-environment jsdom
import { createElement as h } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { exampleCard, parseCard } from '@mtg/dsl';
import type { Decision, GameSession, GameState, ObjectId, PlayerId } from '@mtg/kernel';
import {
  botSeat,
  humanSeat,
  lookupObject,
  pendingDecision,
  scenario,
  simpleAgent,
  withObjects,
} from '@mtg/kernel';
import { ZoneBrowser } from '../../src/board/ZoneBrowser';
import { permanentMarks } from '../../src/board/Battlefield';
import { boardPosition } from '../../src/routes/play/position';
import type { SeatNames } from '../../src/routes/play/position';
import { PlayView } from '../../src/routes/play/PlayView';
import { UNDO_LABEL } from '../../src/routes/play/undo';

const originalMatchMedia = (globalThis as { matchMedia?: unknown }).matchMedia;

afterEach(() => {
  cleanup();
  if (originalMatchMedia === undefined) {
    delete (globalThis as { matchMedia?: unknown }).matchMedia;
  } else {
    (globalThis as { matchMedia?: unknown }).matchMedia = originalMatchMedia;
  }
});

const NAMES: SeatNames = ['You', 'Bot'];
const VIEWER = 0 as PlayerId;
const RAIDER = exampleCard('slc-emberflow-raider');
const GUARDIAN = exampleCard('slc-thornhide-guardian');

function makeCard(name: string, collectorNumber: number) {
  return parseCard({
    kind: 'creature',
    id: `ergo-${String(collectorNumber)}`,
    name,
    rarity: 'common',
    set: { code: 'TST', collectorNumber },
    manaCost: { generic: 1 },
    colors: [],
    subtypes: ['Spirit'],
    power: 1,
    toughness: 1,
  });
}

function sessionOf(state: GameState, pending: Decision | null = pendingDecision(state)): GameSession {
  return {
    seats: [humanSeat('You'), botSeat(simpleAgent('Bot'))],
    state,
    events: [],
    result: null,
    pending,
    choices: [],
    decisions: 0,
    beat: null,
    committed: null,
  };
}

describe('UI ergonomics polish', () => {
  it('offers Clear attacks when attackers are staged and resets to No attacks', () => {
    const state = scenario({
      battlefield: [
        { card: RAIDER, controller: 0, summoningSick: false },
        { card: GUARDIAN, controller: 0, summoningSick: false },
      ],
      step: 'declareAttackers',
      active: 0,
      turn: 4,
    }).state;
    const onChoose = vi.fn();
    render(h(PlayView, { session: sessionOf(state), viewer: VIEWER, names: NAMES, onChoose }));

    expect(screen.queryByRole('button', { name: 'Clear attacks' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Attack with all/i }));
    expect(screen.getByRole('button', { name: 'Attack with 2' })).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Clear attacks' }));
    expect(screen.getByRole('button', { name: 'No attacks' })).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Clear attacks' })).toBeNull();
  });

  it('renders a visual Scry panel with Top/Bottom toggles and submits the exact enumerated index', () => {
    const first = makeCard('First Sight', 1);
    const second = makeCard('Second Sight', 2);
    const state = scenario({ libraries: [[first, second], []] }).state;
    const [a, b] = state.players[0].library as [ObjectId, ObjectId];
    const splits: readonly (readonly [readonly ObjectId[], readonly ObjectId[]])[] = [
      [[a, b], []],
      [[b, a], []],
      [[a], [b]],
      [[b], [a]],
      [[], [a, b]],
      [[], [b, a]],
    ];
    const decision: Decision = {
      kind: 'scry',
      player: 0,
      cards: [a, b],
      complete: true,
      options: splits.map(([top, bottom]) => ({ type: 'scry', player: 0, top, bottom })),
    };
    const onChoose = vi.fn();
    const view = render(
      h(PlayView, { session: sessionOf(state, decision), viewer: VIEWER, names: NAMES, onChoose }),
    );
    const root = view.container as { querySelector(s: string): unknown };
    expect(root.querySelector('.mtg-scry-panel')).not.toBeNull();

    // Move First Sight to bottom, keeping Second Sight on top -> split index 3: [[b], [a]].
    fireEvent.click(screen.getByRole('button', { name: 'Put First Sight on bottom' }));

    // Toggle View board to inspect hand/board without losing in-progress Scry choices, then return.
    fireEvent.click(screen.getByRole('button', { name: 'View board' }));
    expect(root.querySelector('.mtg-scry-panel[data-peeking="true"]')).not.toBeNull();
    expect(root.querySelector('.mtg-scry-panel__cards')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Back to Scry$/ }));
    expect(root.querySelector('.mtg-scry-panel[data-peeking="true"]')).toBeNull();
    expect(root.querySelector('.mtg-scry-panel__cards')).not.toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));

    expect(onChoose).toHaveBeenCalledTimes(1);
    expect(onChoose).toHaveBeenCalledWith(3);
  });

  it('renders Surveil with Graveyard controls and submits the exact enumerated index', () => {
    const first = makeCard('First Sight', 3);
    const state = scenario({ libraries: [[first], []] }).state;
    const [a] = state.players[0].library as [ObjectId];
    const decision: Decision = {
      kind: 'surveil',
      player: 0,
      cards: [a],
      complete: true,
      options: [
        { type: 'surveil', player: 0, top: [a], graveyard: [] },
        { type: 'surveil', player: 0, top: [], graveyard: [a] },
      ],
    };
    const onChoose = vi.fn();
    render(h(PlayView, { session: sessionOf(state, decision), viewer: VIEWER, names: NAMES, onChoose }));

    fireEvent.click(screen.getByRole('button', { name: 'Put First Sight on graveyard' }));
    fireEvent.click(screen.getByRole('button', { name: 'Put on graveyard' }));

    expect(onChoose).toHaveBeenCalledWith(1);
  });

  it('renders Graveyard ZoneBrowser as a visual card grid with inspect and playable action modal', () => {
    const onActivate = vi.fn();
    const view = render(
      h(ZoneBrowser, {
        label: 'Your graveyard',
        drawnLabel: 'Graveyard',
        emptyText: 'Empty',
        cards: [
          { key: 'g1', card: RAIDER },
          { key: 'g2', card: GUARDIAN },
        ],
        playableKeys: new Set(['g1']),
        actionsFor: (key) => (key === 'g1' ? [{ label: 'Return to battlefield', onChoose: onActivate }] : []),
      }),
    );

    fireEvent.click(screen.getByRole('button', { name: /Your graveyard, 2 cards, actions available/i }));
    const root = view.container as {
      querySelector(s: string): HTMLElement | null;
      querySelectorAll(s: string): ArrayLike<HTMLElement>;
    };
    expect(root.querySelectorAll('.mtg-browser__face .mtg-card').length).toBe(2);

    // Clicking an inert card expands the full-card inspect view with an All cards back button.
    const dialog = root.querySelector('.mtg-zone-dialog')!;
    fireEvent.click(within(dialog).getByRole('button', { name: /Thornhide Guardian/i, hidden: true }));
    expect(root.querySelector('.mtg-zone-dialog__body[data-inspect="true"]')).not.toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'All cards', hidden: true }));
    expect(root.querySelector('.mtg-zone-dialog__body[data-inspect="true"]')).toBeNull();

    // Clicking a playable card opens its action modal with Inspect and Cancel.
    fireEvent.click(within(dialog).getByRole('button', { name: /Emberflow Raider/i, hidden: true }));
    const modal = within(dialog).getByRole('group', { name: `Actions for ${RAIDER.name}`, hidden: true });
    expect(within(modal).getByRole('button', { name: 'Inspect', hidden: true })).toBeDefined();
    fireEvent.click(within(modal).getByRole('button', { name: 'Return to battlefield', hidden: true }));
    expect(onActivate).toHaveBeenCalledTimes(1);
  });

  it('requires a 2-tap confirmation on Undo when using a coarse touch pointer', () => {
    (globalThis as { matchMedia?: unknown }).matchMedia = (query: string) => ({
      matches: query === '(pointer: coarse)',
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    });
    const state = scenario({
      battlefield: [{ card: RAIDER, controller: 0 }],
      step: 'precombatMain',
      active: 0,
    }).state;
    const onUndo = vi.fn();
    render(
      h(PlayView, {
        session: sessionOf(state),
        viewer: VIEWER,
        names: NAMES,
        onChoose: () => undefined,
        canUndo: true,
        onUndo,
      }),
    );

    const first = screen.getByRole('button', { name: UNDO_LABEL });
    fireEvent.click(first);
    expect(onUndo).not.toHaveBeenCalled();

    const armed = screen.getByRole('button', { name: /Confirm take back/i });
    expect((armed as { getAttribute(n: string): string | null }).getAttribute('data-armed')).toBe('true');
    fireEvent.click(armed);
    expect(onUndo).toHaveBeenCalledTimes(1);
  });

  it('marks stolen permanents with stolenFrom and a Taken badge', () => {
    const base = scenario({
      battlefield: [{ card: RAIDER, controller: 1 }],
      step: 'precombatMain',
      active: 0,
    }).state;
    const oid = base.battlefield[0]!;
    const object = lookupObject(base.objects, oid)!;
    const stolenState: GameState = {
      ...base,
      objects: withObjects(base.objects, {
        [oid]: {
          ...object,
          controller: 0,
          owner: 1,
        },
      }),
    };
    const position = boardPosition(stolenState, VIEWER, NAMES);
    const permanent = position.you.battlefield.permanents.find((p) => p.key === oid);
    expect(permanent?.stolenFrom).toBe('Bot');
    const marks = permanentMarks(permanent!);
    expect(marks.some((mark) => mark.key === 'stolen' && mark.title === 'Owned by Bot')).toBe(true);
  });

  it('anchors the London Mulligan bottom-pick modal on the picked hand card', () => {
    const state = scenario({
      hands: [[RAIDER, GUARDIAN], []],
      step: 'precombatMain',
      active: 0,
    }).state;
    const [firstOid, secondOid] = state.players[0].hand as [ObjectId, ObjectId];
    const decision: Decision = {
      kind: 'mulligan',
      player: 0,
      mulligans: 1,
      count: 1,
      hand: [firstOid, secondOid],
      complete: true,
      options: [
        { type: 'keepHand', player: 0, bottom: [firstOid] },
        { type: 'keepHand', player: 0, bottom: [secondOid] },
        { type: 'mulligan', player: 0 },
      ],
    };
    const onChoose = vi.fn();
    const view = render(
      h(PlayView, { session: sessionOf(state, decision), viewer: VIEWER, names: NAMES, onChoose }),
    );
    const root = view.container as { querySelector(s: string): HTMLElement | null };
    const slot = root.querySelector(`[data-permanent-key="${firstOid}"] button`)!;
    fireEvent.click(slot);

    const popover = root.querySelector(`.mtg-card-popover[data-anchor-key="${firstOid}"] .mtg-hand-choice`);
    expect(popover).not.toBeNull();
    fireEvent.click(within(popover!).getByRole('button', { name: 'Confirm' }));
    expect(onChoose).toHaveBeenCalledWith(0);
  });
});
