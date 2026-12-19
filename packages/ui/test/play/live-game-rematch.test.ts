// @vitest-environment jsdom
import { createElement as h } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { EXAMPLE_CARDS } from '@mtg/dsl';
import { dealMirrorGame } from '../../src/routes/play/deal';
import { LiveGame, rematchConfig } from '../../src/routes/play/LiveGame';

afterEach(cleanup);

describe('LiveGame New game rematch', () => {
  it('generates a distinct seed and drops prior replay choices on rematch', () => {
    const dealt = dealMirrorGame(EXAMPLE_CARDS, {
      seed: 'draft-m11/game',
      youName: 'You',
      opponentName: 'Bot',
    });
    const first = rematchConfig({ ...dealt.config, choices: [0] }, 1, 'abc123');
    const second = rematchConfig(dealt.config, 2, 'def456');

    expect(first.setup.seed).not.toBe(dealt.config.setup.seed);
    expect(second.setup.seed).not.toBe(first.setup.seed);
    expect(first.choices).toBeUndefined();
    expect(first.setup.decks).toBe(dealt.config.setup.decks);
    if (dealt.config.openingRoll !== undefined) {
      expect(first.openingRoll).toBeDefined();
      expect(first.setup.startingPlayer).toBe(first.openingRoll?.winner);
    }
  });

  it('shuffles up a fresh game seed when clicking New game after conceding', () => {
    const dealt = dealMirrorGame(EXAMPLE_CARDS, {
      seed: 'draft-m11-rematch/game',
      youName: 'You',
      opponentName: 'Bot',
    });
    const config = { ...dealt.config, openingRoll: undefined };
    const { container } = render(h(LiveGame, { config, report: null }));

    const root = container as unknown as {
      readonly querySelectorAll: (selector: string) => Iterable<{ readonly textContent: string | null }>;
    };
    const readHand = (): string =>
      [...root.querySelectorAll(".mtg-board__side[data-seat='you'] .mtg-slot[data-slot='hand']")]
        .map((node) => node.textContent ?? '')
        .join('|');

    const seenHands = new Set<string>([readHand()]);
    // Concede and press New game up to 4 times — a reshuffled deck should produce at least one different hand.
    for (let i = 0; i < 4; i++) {
      const concedeBtn =
        screen.queryByRole('button', { name: /concede/i }) ??
        (() => {
          const menu = screen.queryByRole('button', { name: /game menu/i });
          if (menu) fireEvent.click(menu);
          return screen.getByRole('button', { name: /concede/i });
        })();
      fireEvent.click(concedeBtn);
      const confirm = screen.queryByRole('button', { name: /confirm|yes.*concede|concede game/i });
      if (confirm) fireEvent.click(confirm);
      fireEvent.click(screen.getByRole('button', { name: 'New game' }));
      seenHands.add(readHand());
    }

    expect(seenHands.size).toBeGreaterThan(1);
  });
});
