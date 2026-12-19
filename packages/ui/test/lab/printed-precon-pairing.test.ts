// @vitest-environment jsdom
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createElement as h } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { UiRoute } from '../../src/app/router';
import { loadPrintedConstructedFormat } from '../../src/lab/printed-constructed-format';
import type { LoadedPrintedConstructedFormat } from '../../src/lab/printed-constructed-format';
import { PRECON_OPPONENT_PARAM, PrintedPreconRoute } from '../../src/routes/printed/PrintedPreconRoute';

const WIN_RATES_URL = `formats/scd/deck-win-rates-${'d'.repeat(64)}.json`;
const HEAD_TO_HEAD_URL = `formats/scd/head-to-head-${'e'.repeat(64)}.json`;
const row = {
  id: 'scd',
  name: 'Starter Commander Decks 2022',
  kind: 'constructed',
  variant: 'commander',
  formatUrl: 'formats/scd/scd-constructed-format-v1.json',
  catalogs: [{ code: 'SCD', url: 'formats/scd/scd-printed-catalog-v1.json' }],
  availability: {
    browse: 'available',
    draft: 'unavailable',
    sealed: 'unavailable',
    play: { status: 'supported', reason: 'Verified admission is installed.' },
  },
};

function figure(deckId: string, winRatePercent: number) {
  return {
    name: `Deck ${deckId}`,
    product: 'Example Product',
    commander: `Commander of ${deckId}`,
    winRatePercent,
    games: 100,
    setCode: 'EXA',
    deckId,
  };
}

const winRates = {
  schemaVersion: 1,
  kind: 'commander-precon-win-rates',
  source: {
    name: 'Example Tracker',
    url: 'https://example.test/precons',
    retrieved: '2026-10-10',
    sourceUpdated: '2026-10-10T16:02:00Z',
    pageSha256: 'a'.repeat(64),
    measure: 'win rate of the stock list in tracked four-player games',
    minimumSample: 'at least 20 tracked stock games',
    lowSampleBelowGames: 40,
  },
  decks: [
    figure('chaos-incarnate', 20),
    figure('draconic-destruction', 28),
    figure('first-flight', 21.5),
    figure('grave-danger', 24),
  ],
};

function headToHeadPairing(a: string, b: string, aWins: number, bWins: number) {
  return {
    a,
    b,
    games: aWins + bWins,
    aWins,
    bWins,
    rulesDraws: 0,
    clockDraws: 0,
    aShare: { point: aWins / (aWins + bWins), low: 0, high: 1 },
  };
}

const headToHead = {
  schemaVersion: 2,
  pairings: [
    headToHeadPairing('chaos-incarnate', 'first-flight', 22, 18),
    headToHeadPairing('chaos-incarnate', 'grave-danger', 30, 10),
    headToHeadPairing('chaos-incarnate', 'draconic-destruction', 5, 5),
  ],
};

const read = async (url: string): Promise<unknown> => {
  if (url === WIN_RATES_URL) return winRates;
  if (url === HEAD_TO_HEAD_URL) return headToHead;
  return JSON.parse(readFileSync(`packages/data/data/scd/${url.split('/').at(-1)!}`, 'utf8')) as unknown;
};

let measured: LoadedPrintedConstructedFormat;
let measuredWithHeadToHead: LoadedPrintedConstructedFormat;
let unmeasured: LoadedPrintedConstructedFormat;
beforeAll(async () => {
  vi.stubGlobal('crypto', {
    ...globalThis.crypto,
    subtle: {
      digest: async (_algorithm: string, data: ArrayBuffer) =>
        createHash('sha256').update(Buffer.from(data)).digest().buffer,
    },
    getRandomValues: (array: Uint8Array) => array.fill(7),
  });
  measured = await loadPrintedConstructedFormat({ ...row, deckWinRatesUrl: WIN_RATES_URL }, read);
  measuredWithHeadToHead = await loadPrintedConstructedFormat(
    { ...row, deckWinRatesUrl: WIN_RATES_URL, headToHeadUrl: HEAD_TO_HEAD_URL },
    read,
  );
  unmeasured = await loadPrintedConstructedFormat(row, read);
});
afterEach(cleanup);

function page(loaded: LoadedPrintedConstructedFormat, params: Record<string, string> = {}) {
  const onSetParams = vi.fn();
  render(
    h(PrintedPreconRoute, {
      loaded,
      title: row.name,
      sourceCode: undefined,
      page: 'commander',
      route: { mode: 'play', sub: 'commander', params } as UiRoute,
      onSetParams,
    }),
  );
  return onSetParams;
}

const textOf = (element: unknown): string => (element as { textContent: string | null }).textContent ?? '';

describe('the Commander roster', () => {
  const roster = () => screen.getByRole('table', { name: 'Commander decks' });
  const deckRow = (name: RegExp) => within(roster()).getByRole('row', { name });
  const closest = /^Closest$/;

  it('ranks 4P separately and seats the closest measured opponent', () => {
    const onSetParams = page(measured);
    fireEvent.click(within(roster()).getByRole('button', { name: '4P' }));
    const names = within(roster()).getAllByRole('row').slice(1).map(textOf);
    expect(names[1]).toContain('First Flight');
    expect(names[4]).toContain('Token Triumph');
    expect(textOf(deckRow(/First Flight/))).toContain('21.5%');
    fireEvent.click(screen.getByRole('button', { name: closest }));
    expect(onSetParams).toHaveBeenLastCalledWith({ [PRECON_OPPONENT_PARAM]: 'first-flight' });
  });

  it('keeps unmeasured decks selectable and swaps the seats in one route update', () => {
    const apply = page(unmeasured);
    expect(screen.queryByRole('button', { name: closest })).toBeNull();
    expect(textOf(deckRow(/First Flight/))).toContain('—');
    fireEvent.click(
      within(deckRow(/First Flight/)).getByRole('button', { name: 'Seat First Flight as Opp' }),
    );
    expect(apply).toHaveBeenLastCalledWith({ against: 'first-flight' });
    fireEvent.click(screen.getByRole('button', { name: 'Swap decks' }));
    expect(apply).toHaveBeenLastCalledWith({ deck: 'draconic-destruction', against: 'chaos-incarnate' });
  });

  it('filters by commander name and color identity without seating a deck', () => {
    const apply = page(unmeasured);
    fireEvent.click(screen.getByRole('button', { name: /^blue$/i }));
    expect(within(roster()).getAllByRole('row')).toHaveLength(3);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Filter decks' }), {
      target: { value: 'isperia' },
    });
    expect(within(roster()).getAllByRole('row')).toHaveLength(2);
    expect(deckRow(/First Flight/)).toBeDefined();
    expect(apply).not.toHaveBeenCalled();
  });

  it('shows the H2H share from You’s perspective beside 4P and ignores thin matchups', () => {
    page(measuredWithHeadToHead, { [PRECON_OPPONENT_PARAM]: 'first-flight' });
    expect(textOf(deckRow(/First Flight/))).toContain('21.5%');
    expect(textOf(deckRow(/First Flight/))).toContain('55%');
    expect(textOf(deckRow(/Draconic Destruction/))).toContain('—');
    expect(screen.getByRole('button', { name: closest })).toHaveProperty('disabled', true);
  });
});
