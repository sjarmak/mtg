// @vitest-environment jsdom
/**
 * A saved game is stamped with the kernel's state version. Reopening it after an
 * engine update either resumes it (same version, or an older version whose seed and
 * choices replay to the position it holds) or says plainly that it was saved on
 * older rules, and never silently deals a new game over it.
 */
import { createElement as h } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { parseCard } from '@mtg/dsl';
import type { Card, CardInput } from '@mtg/dsl';
import { parsePreconFile } from '@mtg/deckbuild';
import { STATE_SCHEMA_VERSION } from '@mtg/kernel';
import { PreconGame } from '../../src/routes/play/PreconGame';
import { PRECON_PLAY_LABEL } from '../../src/routes/play/PreconPicker';
import { LEGAL_MOVES_LABEL } from '../../src/routes/play/rail';
import {
  localCheckpointKey,
  OLDER_RULES_MESSAGE,
  readCheckpoint,
  START_OVER_LABEL,
} from '../../src/routes/play/local-checkpoint';

afterEach(cleanup);

const creature = (index: number): Card =>
  parseCard({
    kind: 'creature',
    id: `stand-in-${String(index)}`,
    name: `Understudy ${String(index)}`,
    rarity: 'common',
    set: { code: 'STA', collectorNumber: index + 1 },
    manaCost: { generic: index, G: 1 },
    colors: ['G'],
    power: index + 1,
    toughness: index + 1,
  } satisfies CardInput);

const SET: readonly Card[] = Array.from({ length: 6 }, (_unused, index) => creature(index));
const deck = (id: string) => ({
  id,
  name: id,
  plan: 'Cast and swing.',
  payoff: 'stand-in-0',
  deckSize: 60,
  basics: { G: 24 },
  spells: SET.map((card) => ({ id: card.id, count: 6 })),
});
const FILE = parsePreconFile({ formatVersion: 1, setCode: 'STA', decks: [deck('first'), deck('second')] });

interface Store {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}
const store = (): Store => (globalThis as unknown as { readonly localStorage: Store }).localStorage;
const textOf = (node: unknown): string => (node as { textContent: string | null }).textContent ?? '';
const link = (seed: string) =>
  h(PreconGame, { file: FILE, set: SET, seed, deckId: 'first', opponentDeckId: 'second' });

interface Saved {
  schemaVersion?: number;
  session: { pending: unknown; choices: unknown[]; state: { turn?: unknown; players: { life: number }[] } };
}

/** Plays one move, leaves, and returns the key and the stored save. */
async function playOneMove(seed: string): Promise<{ readonly key: string; readonly saved: Saved }> {
  const key = localCheckpointKey('STA', 'first', 'second', seed);
  const view = render(h(PreconGame, { file: FILE, set: SET, seed }));
  fireEvent.click(screen.getByRole('button', { name: PRECON_PLAY_LABEL }));
  const moves = screen.getByRole('group', { name: LEGAL_MOVES_LABEL });
  fireEvent.click((moves as unknown as { querySelector: (s: string) => Element }).querySelector('button')!);
  const read = (): Saved => JSON.parse(store().getItem(key) ?? 'null') as Saved;
  await waitFor(
    () => {
      expect(read().session.choices.length).toBeGreaterThan(0);
      expect(read().session.pending).not.toBeNull();
    },
    { timeout: 8000 },
  );
  view.unmount();
  return { key, saved: read() };
}

const store_ = (key: string, saved: Saved): void => store().setItem(key, JSON.stringify(saved));

describe('a saved game after an engine update', () => {
  it('stamps the save with the kernel state version', async () => {
    expect((await playOneMove('ckpt-stamp')).saved.schemaVersion).toBe(STATE_SCHEMA_VERSION);
  });

  it('resumes a save written at the current version', async () => {
    const seed = 'ckpt-same';
    const { key, saved } = await playOneMove(seed);
    render(link(seed));
    expect(screen.queryByText(OLDER_RULES_MESSAGE)).toBeNull();
    expect(await screen.findByRole('group', { name: LEGAL_MOVES_LABEL })).toBeTruthy();
    expect(readCheckpoint(key, seed)?.session.choices).toHaveLength(saved.session.choices.length);
  });

  it('resumes an older-version save whose replay lands on the same position', async () => {
    const seed = 'ckpt-replay-match';
    const { key, saved } = await playOneMove(seed);
    store_(key, { ...saved, schemaVersion: STATE_SCHEMA_VERSION - 1 });
    render(link(seed));
    expect(screen.queryByText(OLDER_RULES_MESSAGE)).toBeNull();
    expect(screen.getByRole('group', { name: LEGAL_MOVES_LABEL })).toBeTruthy();
  });

  it('resumes a save with no version stamp the same way', async () => {
    const seed = 'ckpt-unstamped';
    const { key, saved } = await playOneMove(seed);
    const { schemaVersion: _dropped, ...unstamped } = saved;
    store_(key, unstamped);
    render(link(seed));
    expect(screen.queryByText(OLDER_RULES_MESSAGE)).toBeNull();
  });

  it('says it was saved on older rules when the replay does not match, and starts over on request', async () => {
    const seed = 'ckpt-replay-differs';
    const { key, saved } = await playOneMove(seed);
    const [first] = saved.session.state.players;
    store_(key, {
      ...saved,
      schemaVersion: STATE_SCHEMA_VERSION - 1,
      session: {
        ...saved.session,
        state: {
          ...saved.session.state,
          players: [{ ...first!, life: first!.life + 7 }, saved.session.state.players[1]!],
        },
      },
    });
    render(link(seed));
    expect(textOf(screen.getByText(OLDER_RULES_MESSAGE))).toBe(OLDER_RULES_MESSAGE);
    expect(screen.queryByRole('group', { name: LEGAL_MOVES_LABEL })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: START_OVER_LABEL }));
    expect(screen.getByRole('group', { name: LEGAL_MOVES_LABEL })).toBeTruthy();
    expect(readCheckpoint(key, seed)?.session.choices).toHaveLength(0);
  });

  it('shows the same message for a corrupt save and does not overwrite it', async () => {
    const seed = 'ckpt-corrupt';
    const { key } = await playOneMove(seed);
    store().setItem(key, '{"schemaVersion": 1, not json');
    render(link(seed));
    expect(textOf(screen.getByText(OLDER_RULES_MESSAGE))).toBe(OLDER_RULES_MESSAGE);
    expect(store().getItem(key)).toBe('{"schemaVersion": 1, not json');
  });
});
