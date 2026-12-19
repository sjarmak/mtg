// @vitest-environment jsdom
/**
 * Unit regression tests for Issue #507: crowded-board render & layout work.
 *
 * Pins the React memoization boundaries (`Card`, `ZoomPanel`, `GameLog`,
 * `PlayView` derivations), `useBoardMotion`'s zero-sync-layout path, and the
 * explicit `data-*` attributes that replace ancestor `:has()` invalidations.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { createElement as h, useState } from 'react';
import type { ReactElement } from 'react';
import { exampleCard } from '@mtg/dsl';
import type { Card as DslCard } from '@mtg/dsl';
import {
  botSeat,
  choose,
  DEFAULT_AUTO_PASS,
  humanSeat,
  pendingDecision,
  scenario,
  simpleAgent,
} from '@mtg/kernel';
import type { Choice, GameSession, PlayerId } from '@mtg/kernel';
import { describe, expect, it, vi } from 'vitest';
import * as shownOracle from '../../src/card/shown-oracle-text';
import { PlayView } from '../../src/routes/play/PlayView';
import { useBoardMotion } from '../../src/motion/use-board-motion';

const CREATURES: readonly DslCard[] = [
  exampleCard('slc-skywatch-sentinel'),
  exampleCard('slc-windrider-drake'),
  exampleCard('slc-lifebound-cleric'),
  exampleCard('slc-emberflow-raider'),
  exampleCard('slc-graveblade-stalker'),
  exampleCard('slc-thornhide-guardian'),
];
const MOUNTAIN = exampleCard('slc-mountain');
const PLAINS = exampleCard('slc-plains');
const LASH = exampleCard('slc-lightning-lash');

function distinctCreature(index: number, side: PlayerId): DslCard {
  const base = CREATURES[index % CREATURES.length] ?? CREATURES[0]!;
  return {
    ...base,
    id: `${base.id}-s${String(side)}-n${String(index)}`,
    name: `${base.name} ${String(index + 1)}`,
  };
}

function crowdedSession(step: 'precombatMain' | 'declareAttackers'): GameSession {
  const battlefield = ([0, 1] as const).flatMap((controller) => [
    ...Array.from({ length: 8 }, (_unused, index) => ({
      card: distinctCreature(index, controller as PlayerId),
      controller: controller as PlayerId,
      tapped: step === 'precombatMain' && index % 4 === 3,
      summoningSick: false,
    })),
    ...Array.from({ length: 4 }, () => ({
      card: controller === 0 ? MOUNTAIN : PLAINS,
      controller: controller as PlayerId,
      tapped: false,
      summoningSick: false,
    })),
  ]);
  const built = scenario({
    seed: `ui/crowded-board-perf-unit/${step}`,
    battlefield,
    hands: [
      [LASH, CREATURES[0]!, CREATURES[1]!, PLAINS, MOUNTAIN],
      [CREATURES[2]!, CREATURES[3]!],
    ],
    active: 0,
    turn: 7,
    step,
  });
  const pending = pendingDecision(built.state);
  if (pending === null) throw new Error('expected a pending decision');
  return {
    seats: [humanSeat('You'), botSeat(simpleAgent('Bot'))],
    state: built.state,
    events: built.events,
    result: null,
    pending,
    choices: [],
    decisions: 0,
    beat: null,
    committed: null,
  };
}

function LiveCrowded(props: { readonly initial: GameSession }): ReactElement {
  const [session, setSession] = useState(props.initial);
  return h(PlayView, {
    session,
    viewer: 0 as PlayerId,
    names: ['You', 'Bot'],
    autoPass: DEFAULT_AUTO_PASS,
    onAutoPass: () => undefined,
    onYield: () => undefined,
    onChoose: (choice: Choice): void => {
      setSession((current) => choose(current, choice));
    },
  });
}

interface QueryableNode {
  querySelector(selector: string): QueryableNode | null;
  getAttribute(name: string): string | null;
  readonly textContent: string | null;
}

describe('crowded-board render and layout work (#507)', () => {
  it('memoizes unchanged Card faces and ZoomPanels when toggling an attacker on a 24-permanent board', () => {
    const spy = vi.spyOn(shownOracle, 'shownOracleText');
    try {
      const { container } = render(h(LiveCrowded, { initial: crowdedSession('declareAttackers') }));
      const root = container as unknown as QueryableNode;
      // Initial render draws all 24 permanents + 5 hand cards, each with its ZoomPanel (58 Card faces).
      const initialCalls = spy.mock.calls.length;
      expect(initialCalls).toBeGreaterThanOrEqual(50);

      // Verify explicit ancestor attributes emitted on the crowded board.
      const board = root.querySelector('.mtg-board');
      expect(board?.getAttribute('data-crowded')).toBe('true');
      expect(board?.getAttribute('data-combat')).toBe('true');
      expect(board?.getAttribute('data-has-steps')).toBe('true');

      spy.mockClear();

      // Toggle a single attacker from your battlefield into the combat band.
      const firstCreature = root.querySelector(
        ".mtg-board__side[data-seat='you'] .mtg-board__spells .mtg-card",
      );
      expect(firstCreature).not.toBeNull();
      fireEvent.click(firstCreature as unknown as Parameters<typeof fireEvent.click>[0]);

      // Only the moved creature (face + zoom in CombatZone) should re-render,
      // not the other 23 permanents or 5 hand cards (which was 58 renders before memoization).
      expect(spy.mock.calls.length).toBeLessThanOrEqual(4);
    } finally {
      spy.mockRestore();
    }
  });

  it('skips ZoomPanel re-renders when staging a removal spell on a 24-permanent board', () => {
    const spy = vi.spyOn(shownOracle, 'shownOracleText');
    try {
      render(h(LiveCrowded, { initial: crowdedSession('precombatMain') }));
      const initialCalls = spy.mock.calls.length;
      expect(initialCalls).toBeGreaterThanOrEqual(50);

      spy.mockClear();
      const lashButton = screen
        .getAllByRole('button')
        .find((button) => {
          const node = button as unknown as QueryableNode;
          return (node.getAttribute('aria-label') ?? node.textContent ?? '').includes('Lightning Lash');
        });
      expect(lashButton).toBeDefined();
      fireEvent.click(lashButton!);

      // None of the 29 ZoomPanels re-render, and only faces whose interactive/selected state flipped re-render.
      expect(spy.mock.calls.length).toBeLessThan(initialCalls / 2);
    } finally {
      spy.mockRestore();
    }
  });

  it('defers passive motion snapshots off useLayoutEffect when no events animate', () => {
    const rects = vi.fn(() => ({ x: 0, y: 0, width: 80, height: 112 }));
    const rafHost = globalThis as unknown as {
      requestAnimationFrame?: (cb: () => void) => number;
      cancelAnimationFrame?: (id: number) => void;
    };
    const originalRaf = rafHost.requestAnimationFrame;
    const originalCancel = rafHost.cancelAnimationFrame;
    const queued: (() => void)[] = [];
    rafHost.requestAnimationFrame = (cb: () => void): number => {
      queued.push(cb);
      return queued.length;
    };
    rafHost.cancelAnimationFrame = () => undefined;

    interface NodeWithRect {
      querySelector(selector: string): NodeWithRect | null;
      getBoundingClientRect?: () => { x: number; y: number; width: number; height: number };
    }

    function Harness(props: { readonly tick: number }): ReactElement {
      const motion = useBoardMotion({ events: [], viewer: 0 as PlayerId });
      return h(
        'div',
        {
          'data-tick': props.tick,
          ref: (node: unknown): void => {
            const host = node as NodeWithRect | null;
            if (host !== null) {
              const card = host.querySelector('[data-permanent-key]');
              if (card !== null) {
                card.getBoundingClientRect = rects;
              }
            }
            motion.ref(node);
          },
        },
        h('div', { className: 'mtg-board' }, h('div', { 'data-permanent-key': 'obj-1' })),
      );
    }

    try {
      const { rerender } = render(h(Harness, { tick: 0 }));
      // Initial commit with no cues does not force synchronous getBoundingClientRect during useLayoutEffect.
      expect(rects).not.toHaveBeenCalled();

      // Re-rendering without new events (e.g. selection/targeting click) also forces zero sync rects.
      rerender(h(Harness, { tick: 1 }));
      expect(rects).not.toHaveBeenCalled();

      // Running the scheduled animation frame captures the passive snapshot after paint.
      act(() => {
        const last = queued.at(-1);
        last?.();
      });
      expect(rects).toHaveBeenCalledTimes(1);
    } finally {
      if (originalRaf === undefined) delete rafHost.requestAnimationFrame;
      else rafHost.requestAnimationFrame = originalRaf;
      if (originalCancel === undefined) delete rafHost.cancelAnimationFrame;
      else rafHost.cancelAnimationFrame = originalCancel;
    }
  });
});
