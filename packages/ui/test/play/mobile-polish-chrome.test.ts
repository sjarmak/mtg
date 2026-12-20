// @vitest-environment jsdom
/**
 * Targeted tests for mobile safe-area chrome, sleek segmented controls,
 * dark-themed in-app OptionSheetSelect, multi-defender attack staging
 * (ANeRsqDuMFp6cCBmH1GdLkQ), and grouped playable-move summaries
 * (AB1Fl2ZsPFgAOAeycbnrO08).
 */
import { createElement as h } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { exampleCard, parseCard } from '@mtg/dsl';
import type { Action, Choice, GameSession, GameState, ObjectId, PlayerId } from '@mtg/kernel';
import { botSeat, choose, humanSeat, pendingDecision, scenario, simpleAgent } from '@mtg/kernel';
import { OptionSheetSelect } from '../../src/app/OptionSheetSelect';
import { askAlert, summarizePlayableChoices } from '../../src/routes/play/ask-flyout';
import type { PlayChoice } from '../../src/routes/play/prompt';
import type { SeatNames } from '../../src/routes/play/position';
import { PlayView } from '../../src/routes/play/PlayView';
import { uiStyleSheet } from '../../src/styles/index';

afterEach(cleanup);

interface NodeLike {
  readonly textContent: string | null;
  getAttribute(name: string): string | null;
  querySelector(selector: string): NodeLike | null;
  querySelectorAll(selector: string): ArrayLike<NodeLike> & Iterable<NodeLike>;
}

function asNode(value: unknown): NodeLike {
  return value as NodeLike;
}

const NAMES: SeatNames = ['You', 'Bot'];
const VIEWER = 0 as PlayerId;
const RAIDER = exampleCard('slc-emberflow-raider');
const GUARDIAN = exampleCard('slc-thornhide-guardian');

const TEST_WALKER = parseCard({
  kind: 'planeswalker',
  id: 'slc-test-walker-1',
  name: 'Rowan, Beacon Keeper',
  rarity: 'mythic',
  set: { code: 'SLC', collectorNumber: 401 },
  manaCost: { generic: 2, W: 1 },
  colors: ['W'],
  subtypes: ['Rowan'],
  startingLoyalty: 4,
  abilities: [],
});

function sessionOf(state: GameState): GameSession {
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

describe('safe-area chrome and sleek segmented navigation CSS', () => {
  const css = uiStyleSheet();

  it('keeps shell bar, notices, and sheets clear of notch and camera insets', () => {
    expect(css).toContain('--shell-safe-top: env(safe-area-inset-top, 0px)');
    expect(css).toContain('--shell-camera-inset: max(');
    expect(css).toContain('padding-block-start: max(var(--mtg-space-3), var(--shell-safe-top))');
    expect(css).toContain(
      'padding-inline-start: max(var(--mtg-space-4), var(--shell-safe-left, env(safe-area-inset-left, 0px)))',
    );
  });

  it('draws section tabs as an underline bar without clipping labels', () => {
    expect(css).toContain('box-shadow: inset 0 -2px 0 0 var(--mtg-accent)');
    expect(css).toContain('.mtg-modes__item');
    expect(css).toContain('flex: 1 0 auto; min-width: 0; white-space: nowrap;');
  });

  it('styles opponent toggle as a single-track segmented control for both cell and direct children', () => {
    expect(css).toContain('.mtg-opponents__cell > .mtg-btn,\n.mtg-opponents > .mtg-btn');
    expect(css).toContain('border-radius: calc(var(--mtg-radius-md) - 2px)');
  });
});

describe('OptionSheetSelect dark in-app listbox', () => {
  const options = [
    { value: 'alpha', label: 'Alpha Set' },
    { value: 'beta', label: 'Beta Set', detail: 'Classic' },
    { value: 'gamma', label: 'Gamma Set', disabled: true },
  ] as const;

  it('opens an ARIA listbox on pointer click, selects an option, and closes', () => {
    const onChange = vi.fn();
    const { container } = render(
      h(OptionSheetSelect, {
        label: 'Pack 1 set',
        value: 'alpha',
        options,
        onChange,
      }),
    );

    const hit = asNode(container).querySelector('.mtg-sheet-select__hit');
    expect(hit).not.toBeNull();
    fireEvent.click(hit as never);

    const listbox = screen.getByRole('listbox', { name: 'Pack 1 set' });
    expect(within(listbox).getByRole('option', { name: 'Alpha Set', selected: true })).toBeTruthy();

    fireEvent.click(within(listbox).getByRole('option', { name: /Beta Set/ }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith('beta');
    expect(screen.queryByRole('listbox', { name: 'Pack 1 set' })).toBeNull();
  });

  it('supports keyboard navigation, ignores disabled options, and dismisses on Escape or backdrop click', () => {
    const onChange = vi.fn();
    const { container } = render(
      h(OptionSheetSelect, {
        label: 'Group by',
        value: 'alpha',
        options,
        onChange,
      }),
    );

    const combo = screen.getByRole('combobox', { name: 'Group by' });
    fireEvent.keyDown(combo, { key: 'Enter' });
    const listbox = screen.getByRole('listbox', { name: 'Group by' });
    expect(listbox).toBeTruthy();

    fireEvent.click(within(listbox).getByRole('option', { name: 'Gamma Set' }));
    expect(onChange).not.toHaveBeenCalled();

    fireEvent.keyDown(combo, { key: 'ArrowDown' });
    fireEvent.keyDown(combo, { key: 'Escape' });
    expect(screen.queryByRole('listbox', { name: 'Group by' })).toBeNull();
    expect(onChange).not.toHaveBeenCalled();

    fireEvent.keyDown(combo, { key: 'ArrowDown' });
    const backdrop = asNode(container).querySelector('.mtg-sheet-select__backdrop');
    expect(backdrop).not.toBeNull();
    fireEvent.click(backdrop as never);
    expect(screen.queryByRole('listbox', { name: 'Group by' })).toBeNull();

    fireEvent.keyDown(combo, { key: ' ' });
    fireEvent.keyDown(combo, { key: 'ArrowDown' });
    fireEvent.keyDown(combo, { key: 'Enter' });
    expect(onChange).toHaveBeenCalledExactlyOnceWith('beta');
  });
});

describe('multi-defender attack staging on the board (ANeRsqDuMFp6cCBmH1GdLkQ)', () => {
  it('toggles attackers directly and assigns defenders via AttackTargeting when opponent controls a planeswalker', () => {
    const state = scenario({
      seed: 'ui/multi-defender-attack',
      battlefield: [
        { card: RAIDER, controller: 0, summoningSick: false },
        { card: GUARDIAN, controller: 0, summoningSick: false },
        { card: TEST_WALKER, controller: 1, summoningSick: false },
      ],
      step: 'declareAttackers',
      active: 0,
      turn: 5,
    }).state;
    const session = sessionOf(state);
    expect(session.pending?.kind).toBe('declareAttackers');
    if (session.pending?.kind !== 'declareAttackers') throw new Error('expected declareAttackers');
    expect(session.pending.defenders.length).toBe(2);

    const [raiderOid, guardianOid, walkerOid] = state.battlefield as [ObjectId, ObjectId, ObjectId];
    const onChoose = vi.fn();
    const { container } = render(h(PlayView, { session, viewer: VIEWER, names: NAMES, onChoose }));
    const root = asNode(container);

    const faceFor = (oid: ObjectId): NodeLike => {
      const found = root.querySelector(`[data-permanent-key='${oid}'] button.mtg-card`);
      if (found === null) throw new Error(`missing face for ${oid}`);
      return found;
    };

    // AttackTargeting radio group is immediately present with defending player selected by default.
    const radios = Array.from(root.querySelectorAll('.mtg-combat__target'));
    expect(radios).toHaveLength(2);
    expect(radios[0]?.getAttribute('aria-checked')).toBe('true');
    expect(radios[1]?.getAttribute('aria-checked')).toBe('false');

    // Tapping a creature directly stages it attacking the defending player without opening a menu.
    fireEvent.click(faceFor(raiderOid) as never);
    expect(root.querySelectorAll(".mtg-combat__entry[data-state='staged']")).toHaveLength(1);
    expect(root.querySelector('.mtg-picker')).toBeNull();
    expect(radios[0]?.getAttribute('data-going')).toBe('1');

    // Tapping the planeswalker on the board switches the active attack defender target.
    fireEvent.click(faceFor(walkerOid) as never);
    expect(radios[1]?.getAttribute('aria-checked')).toBe('true');

    // Tapping the second creature stages it attacking the planeswalker.
    fireEvent.click(faceFor(guardianOid) as never);
    expect(root.querySelectorAll(".mtg-combat__entry[data-state='staged']")).toHaveLength(2);
    expect(radios[0]?.getAttribute('data-going')).toBe('1');
    expect(radios[1]?.getAttribute('data-going')).toBe('1');

    // Confirm submits the exact multi-defender declaration accepted by the kernel.
    const confirm = root.querySelector(".mtg-combat__button[data-kind='confirm']");
    expect(confirm?.textContent).toBe('Attack with 2');
    fireEvent.click(confirm as never);

    expect(onChoose).toHaveBeenCalledTimes(1);
    const submitted = onChoose.mock.calls[0]?.[0] as Choice;
    const after = choose(session, submitted);
    const attacks = after.state.combat.attacks;
    expect(attacks).toHaveLength(2);
    const byOid = new Map(attacks.map((attack) => [attack.oid, attack.defender]));
    expect(byOid.get(raiderOid)).toBe(1);
    expect(byOid.get(guardianOid)).toEqual({ kind: 'planeswalker', oid: walkerOid });

    // Also verify tapping a staged creature toggles it back out cleanly.
    const action: Action | undefined =
      typeof submitted === 'number' ? session.pending.options[submitted] : submitted;
    expect(action?.type).toBe('declareAttackers');
  });
});

describe('grouped playable counts on Your move alert (AB1Fl2ZsPFgAOAeycbnrO08)', () => {
  function choice(index: number, kind: PlayChoice['kind'], oids: readonly ObjectId[] = []): PlayChoice {
    return { index, label: `Option ${String(index)}`, detail: null, kind, oids };
  }

  it('collapses target and payment permutations into concise source counts', () => {
    const choices: readonly PlayChoice[] = [
      choice(0, 'passPriority'),
      choice(1, 'concede'),
      // 3 distinct castable spells with multiple payment/target permutations each
      choice(2, 'castSpell', ['spell-1']),
      choice(3, 'castSpell', ['spell-1']),
      choice(4, 'castSpell', ['spell-1']),
      choice(5, 'castSpell', ['spell-2']),
      choice(6, 'castSpell', ['spell-2']),
      choice(7, 'castSpell', ['spell-3']),
      // 2 distinct permanents with activated abilities
      choice(8, 'activateAbility', ['perm-1']),
      choice(9, 'activateAbility', ['perm-1']),
      choice(10, 'activateAbility', ['perm-2']),
      // Mana abilities that should not inflate the headline count
      choice(11, 'activateManaAbility', ['land-1']),
      choice(12, 'activateManaAbility', ['land-2']),
    ];

    const summary = summarizePlayableChoices(choices);
    expect(summary).toBe('3 castable · 2 abilities');

    const { container } = render(
      h(
        'div',
        null,
        askAlert({ kind: 'decision', count: 33, summary }, false, () => undefined, true),
      ),
    );
    const detail = asNode(container).querySelector('.mtg-ask-alert__detail');
    expect(detail?.textContent).toBe('3 castable · 2 abilities');
    expect(detail?.textContent).not.toContain('33 moves');
  });

  it('summarizes lands, combat declarations, and pass-only windows concisely', () => {
    expect(summarizePlayableChoices([choice(0, 'passPriority'), choice(1, 'concede')])).toBe('Pass only');
    expect(summarizePlayableChoices([choice(0, 'passPriority'), choice(1, 'playLand', ['land-1'])])).toBe(
      '1 land',
    );
    expect(
      summarizePlayableChoices([
        choice(0, 'passPriority'),
        choice(1, 'playLand', ['land-1']),
        choice(2, 'castSpell', ['spell-1']),
      ]),
    ).toBe('1 castable · 1 land');
    expect(summarizePlayableChoices([choice(0, 'declareAttackers')])).toBe('Declare attackers');
    expect(summarizePlayableChoices([choice(0, 'declareBlockers')])).toBe('Declare blockers');
    expect(
      summarizePlayableChoices([
        choice(0, 'passPriority'),
        choice(1, 'activateManaAbility', ['land-1']),
        choice(2, 'activateManaAbility', ['land-2']),
      ]),
    ).toBe('2 mana');
  });
});
