// @vitest-environment jsdom
/**
 * The opponent switch (`src/routes/play/opponent.ts`): greedy unless somebody
 * turns the strong bot on, kept across reloads, read by the dealer, and a game
 * dealt with the strong bot says it is thinking between a press and the bot's
 * answer, ignoring a second press made meanwhile.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { EXAMPLE_CARDS } from '@mtg/dsl';
import { dealMirrorGame } from '../../src/routes/play/deal';
import { OPPONENT_KEY, readOpponent, writeOpponent } from '../../src/routes/play/opponent';
import { usePlaySession } from '../../src/routes/play/use-session';

interface StoreLike {
  clear(): void;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function store(): StoreLike {
  const found = (globalThis as { readonly localStorage?: StoreLike }).localStorage;
  if (found === undefined) throw new Error('this test needs a jsdom localStorage');
  return found;
}

afterEach(() => {
  cleanup();
  store().clear();
});

describe('opponent switch', { timeout: 60_000 }, () => {
  it('is greedy until somebody picks the strong bot, and keeps the pick', () => {
    expect(readOpponent()).toBe('greedy');
    store().setItem(OPPONENT_KEY, 'yes');
    expect(readOpponent()).toBe('greedy');
    expect(writeOpponent('strong')).toBe(true);
    expect(readOpponent()).toBe('strong');
  });

  it('deals greedy by default and the strong bot when asked', () => {
    const greedy = dealMirrorGame(EXAMPLE_CARDS, { seed: 'opponent/greedy' }).config;
    const strong = dealMirrorGame(EXAMPLE_CARDS, { seed: 'opponent/strong', opponent: 'strong' }).config;
    expect(greedy.botThinks).toBeUndefined();
    expect(strong.botThinks).toBe(true);
    const seat = strong.seats[1];
    expect(seat.kind).toBe('bot');
  });

  it('shows thinking between a press and the answer, and ignores a press meanwhile', async () => {
    const config = dealMirrorGame(EXAMPLE_CARDS, { seed: 'opponent/thinking', opponent: 'strong' }).config;
    const { result } = renderHook(() => usePlaySession(config));
    expect(result.current.thinking).toBe(false);
    const before = result.current.session.choices.length;
    act(() => {
      result.current.choose(0);
      result.current.choose(0);
    });
    expect(result.current.thinking).toBe(true);
    expect(result.current.session.choices).toHaveLength(before);
    await waitFor(() => {
      expect(result.current.thinking).toBe(false);
    });
    // Exactly one press landed: the same deal pressed once records the same game.
    const once = renderHook(() => usePlaySession(config));
    act(() => {
      once.result.current.choose(0);
    });
    await waitFor(() => {
      expect(once.result.current.thinking).toBe(false);
    });
    expect(result.current.session.choices.length).toBeGreaterThan(before);
    expect(result.current.session.choices).toEqual(once.result.current.session.choices);
    expect(result.current.error).toBeNull();
  });
});
