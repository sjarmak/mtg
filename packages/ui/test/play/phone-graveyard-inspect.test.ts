// @vitest-environment jsdom
/**
 * Phone graveyard-target mid-choice inspect (`<= 640px` / coarse pointer):
 *
 * Opening a graveyard card's inspector (`FullCardView` or `ZoneBrowser` inspect)
 * during an active graveyard-target choice and closing it via Close, Escape, or
 * backdrop tap must preserve the active choice/target selection, must never pass
 * priority accidentally, and must let the player complete the target choice.
 */
import { createElement as h } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { exampleCard, parseCard } from '@mtg/dsl';
import type { Choice, GameSession, GameState } from '@mtg/kernel';
import { botSeat, humanSeat, pendingDecision, scenario, simpleAgent } from '@mtg/kernel';
import { LONG_PRESS_MS } from '../../src/card/press';
import { FULL_VIEW_SUFFIX } from '../../src/routes/play/full-view';
import { PlayView, PRIORITY_LABEL } from '../../src/routes/play/PlayView';
import type { SeatNames } from '../../src/routes/play/position';
import { clearPreferences } from '../support/preferences';

const VIEWER = 0;
const NAMES: SeatNames = ['You', 'Bot'];
const MOUNTAIN = exampleCard('slc-mountain');
const RAIDER = exampleCard('slc-emberflow-raider');
const GUARDIAN = exampleCard('slc-thornhide-guardian');

const RECALL_FROM_DUST = parseCard({
  id: 'test-recall-from-dust',
  name: 'Recall from Dust',
  kind: 'sorcery',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 99 },
  manaCost: { generic: 1, R: 1 },
  colors: ['R'],
  effects: [{ kind: 'returnToHand', target: { kind: 'targetCardInYourGraveyard' } }],
});

function setPhoneMatchMedia(): void {
  (globalThis as { matchMedia?: unknown }).matchMedia = (query: string) => ({
    matches:
      query === '(pointer: coarse)' ||
      query === '(max-width: 640px)' ||
      query.includes('max-width: 640px') ||
      query.includes('pointer: coarse'),
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  });
}

function seated(state: GameState): GameSession {
  const pending = pendingDecision(state);
  if (pending === null) throw new Error('expected pending decision');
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

function graveyardTargetScenario(): GameState {
  return scenario({
    hands: [[RECALL_FROM_DUST], []],
    battlefield: [
      { card: MOUNTAIN, controller: 0 },
      { card: MOUNTAIN, controller: 0 },
    ],
    graveyards: [[RAIDER, GUARDIAN], []],
  }).state;
}

afterEach(() => {
  vi.useRealTimers();
  cleanup();
  clearPreferences();
  delete (globalThis as { matchMedia?: unknown }).matchMedia;
});

describe('Phone graveyard-target mid-choice inspect', () => {
  it('preserves staged graveyard targeting across FullCardView close, Escape, and backdrop tap without passing priority', () => {
    setPhoneMatchMedia();
    const onChoose = vi.fn<(choice: Choice) => void>();
    const state = graveyardTargetScenario();
    const session = seated(state);
    const view = render(h(PlayView, { session, viewer: VIEWER, names: NAMES, onChoose }));
    const root = view.container as unknown as {
      querySelector(selector: string): HTMLElement | null;
      querySelectorAll(selector: string): ArrayLike<HTMLElement>;
    };

    // Start casting Recall from Dust -> enters graveyard Targets choice stage.
    const recallCard = root.querySelector('[data-slot="hand"] > button.mtg-card');
    if (recallCard === null) throw new Error('expected Recall from Dust in hand');
    fireEvent.click(recallCard);

    const cardChoices = screen.getByRole('group', { name: 'Card choices' });
    const graveyardChoiceCard = within(cardChoices).getByRole('button', { name: /Emberflow Raider/i });
    expect(screen.getByRole('group', { name: 'Casting Recall from Dust' })).toBeTruthy();

    const openInspectorByLongPress = (card: HTMLElement): void => {
      vi.useFakeTimers();
      fireEvent.pointerDown(card, {
        pointerId: 1,
        pointerType: 'touch',
        isPrimary: true,
        clientX: 40,
        clientY: 40,
      });
      act(() => {
        vi.advanceTimersByTime(LONG_PRESS_MS + 10);
      });
      vi.useRealTimers();
    };

    // 1. Long-press graveyard choice card on phone -> opens FullCardView inspector.
    openInspectorByLongPress(graveyardChoiceCard);

    const fullView = screen.getByRole('dialog', { name: `Emberflow Raider, ${FULL_VIEW_SUFFIX}` });
    expect(fullView).toBeTruthy();

    // Pressing Space while FullCardView is open must NOT pass priority.
    const doc = (globalThis as { readonly document?: unknown }).document;
    fireEvent.keyDown(doc as never, { key: ' ' });
    expect(onChoose).not.toHaveBeenCalled();

    // Close via explicit Close button -> staged choice & Card choices are still active.
    fireEvent.click(within(fullView).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog', { name: new RegExp(FULL_VIEW_SUFFIX) })).toBeNull();
    expect(onChoose).not.toHaveBeenCalled();
    expect(screen.getByRole('group', { name: 'Casting Recall from Dust' })).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Card choices' })).toBeTruthy();

    // 2. Re-open inspector via long-press and close via Escape -> must not clear staged cast!
    openInspectorByLongPress(
      within(screen.getByRole('group', { name: 'Card choices' })).getByRole('button', {
        name: /Thornhide Guardian/i,
      }),
    );
    const fullGuardian = screen.getByRole('dialog', { name: `Thornhide Guardian, ${FULL_VIEW_SUFFIX}` });
    fireEvent.keyDown(fullGuardian, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: new RegExp(FULL_VIEW_SUFFIX) })).toBeNull();
    expect(onChoose).not.toHaveBeenCalled();
    expect(screen.getByRole('group', { name: 'Casting Recall from Dust' })).toBeTruthy();

    // 3. Re-open inspector and dismiss by tapping backdrop -> must swallow tap click-through (Pass never fires).
    const priorityGroup = screen.getByRole('group', { name: PRIORITY_LABEL });
    const passBtn = within(priorityGroup).getByRole('button', { name: /Pass/i });
    openInspectorByLongPress(
      within(screen.getByRole('group', { name: 'Card choices' })).getByRole('button', {
        name: /Emberflow Raider/i,
      }),
    );
    const scrim = screen.getByRole('dialog', { name: `Emberflow Raider, ${FULL_VIEW_SUFFIX}` });
    fireEvent.pointerDown(scrim);
    fireEvent.pointerUp(scrim);
    fireEvent.click(passBtn);
    expect(screen.queryByRole('dialog', { name: new RegExp(FULL_VIEW_SUFFIX) })).toBeNull();
    expect(onChoose).not.toHaveBeenCalled();
    expect(screen.getByRole('group', { name: 'Casting Recall from Dust' })).toBeTruthy();

    // 4. Now complete the graveyard-target choice and confirm the spell cast.
    const liveChoice = within(screen.getByRole('group', { name: 'Card choices' })).getByRole('button', {
      name: /Emberflow Raider/i,
    });
    fireEvent.click(liveChoice);
    const castBtn = screen.getByRole('button', { name: 'Cast Recall from Dust' });
    fireEvent.click(castBtn);
    expect(onChoose).toHaveBeenCalledTimes(1);
    const chosenIndex = onChoose.mock.calls[0]?.[0];
    expect(typeof chosenIndex).toBe('number');
    expect(session.pending?.options[chosenIndex as number]?.type).toBe('castSpell');
  });

  it('preserves staged graveyard choice across ZoneBrowser graveyard inspect & Escape on phone', () => {
    setPhoneMatchMedia();
    const onChoose = vi.fn<(choice: Choice) => void>();
    const state = graveyardTargetScenario();
    const session = seated(state);
    const view = render(h(PlayView, { session, viewer: VIEWER, names: NAMES, onChoose }));
    const root = view.container as unknown as { querySelector(selector: string): HTMLElement | null };

    // Start casting Recall from Dust -> targets stage.
    const recallCard = root.querySelector('[data-slot="hand"] > button.mtg-card');
    if (recallCard === null) throw new Error('expected Recall from Dust in hand');
    fireEvent.click(recallCard);
    expect(screen.getByRole('group', { name: 'Casting Recall from Dust' })).toBeTruthy();

    // Open Your graveyard browser while targeting is active.
    fireEvent.click(screen.getByRole('button', { name: /your graveyard, 2 cards, actions available/i }));
    const gyDialog = root.querySelector('.mtg-zone-dialog') as HTMLElement | null;
    if (gyDialog === null) throw new Error('expected graveyard dialog');

    // Tap Emberflow Raider -> opens action modal -> tap Inspect.
    const raiderBtn = within(gyDialog).getAllByRole('button', { name: /Emberflow Raider/i, hidden: true })[0];
    if (raiderBtn === undefined) throw new Error('expected Emberflow Raider in graveyard');
    fireEvent.click(raiderBtn);
    const modal = within(gyDialog).getByRole('group', { name: 'Actions for Emberflow Raider', hidden: true });
    fireEvent.click(within(modal).getByRole('button', { name: 'Inspect', hidden: true }));
    expect(root.querySelector('.mtg-zone-dialog__body[data-inspect="true"]')).not.toBeNull();

    // Pressing Escape inside the ZoneBrowser inspect steps back without clearing PlayView's staged cast or passing priority.
    fireEvent.keyDown(gyDialog, { key: 'Escape' });
    expect(onChoose).not.toHaveBeenCalled();
    expect(screen.getByRole('group', { name: 'Casting Recall from Dust' })).toBeTruthy();

    // Tap Emberflow Raider -> Choose target -> confirm cast!
    fireEvent.click(within(gyDialog).getAllByRole('button', { name: /Emberflow Raider/i, hidden: true })[0]!);
    const actionModal = within(gyDialog).getByRole('group', {
      name: 'Actions for Emberflow Raider',
      hidden: true,
    });
    fireEvent.click(within(actionModal).getByRole('button', { name: 'Choose target', hidden: true }));
    expect(onChoose).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Cast Recall from Dust' }));
    expect(onChoose).toHaveBeenCalledTimes(1);
  });
});
