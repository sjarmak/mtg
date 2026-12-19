// @vitest-environment jsdom
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createElement as h } from 'react';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { preparePrintedLimitedFormat } from '@mtg/draft-export';
import type { PreparedPrintedLimitedFormat } from '@mtg/draft-export';
import { PrintedFormatRoute } from '../../src/routes/printed/PrintedFormatRoute';
import type { PrintedFormatState } from '../../src/routes/printed/use-printed-format';
import { writeStored } from '../../src/routes/deck/local-store';

let prepared: PreparedPrintedLimitedFormat;
beforeAll(async () => {
  const read = (name: string): unknown => JSON.parse(readFileSync(`packages/data/data/isd/${name}`, 'utf8'));
  prepared = await preparePrintedLimitedFormat(
    read('isd-limited-format-v1.json'),
    [read('isd-printed-catalog-v1.json')],
    async (text) => createHash('sha256').update(text).digest('hex'),
  );
});
afterEach(() => {
  cleanup();
  localStorage.clear();
});

function ready(
  play: Extract<PrintedFormatState, { readonly status: 'ready' }>['value']['availability']['play'] = {
    status: 'unavailable',
    reason: 'Full Forge admission is incomplete.',
  },
): PrintedFormatState {
  return {
    status: 'ready',
    value: {
      availability: {
        browse: 'available',
        draft: 'available',
        sealed: 'available',
        play,
      },
      rarities: {},
      tokens: [],
      prepared,
      catalogs: [],
    },
  } as PrintedFormatState;
}

it('keeps pack facts and play admission copy off the draft setup', () => {
  const route = { mode: 'play' as const, sub: 'draft' as const, params: {} };
  const props = {
    title: 'Innistrad',
    sourceCode: undefined,
    page: 'draft' as const,
    route,
    onSetParams: vi.fn(),
  };
  const supported = render(
    h(PrintedFormatRoute, {
      ...props,
      state: ready({ status: 'supported', reason: 'Verified admission is installed.' }),
    }),
  );
  expect(screen.queryByText(/8 seats|Bot picks are estimates/)).toBeNull();
  expect(screen.queryByText(/Verified admission is installed/)).toBeNull();
  supported.unmount();
  render(
    h(PrintedFormatRoute, {
      ...props,
      state: ready({ status: 'experimental', reason: 'Partial admission evidence.' }),
    }),
  );
  expect(screen.queryByText(/You can try a Forge match/)).toBeNull();
  expect(screen.queryByText(/Partial admission evidence/)).toBeNull();
});

it('keeps unavailable play reasons on the cards gallery without supported-state narration', () => {
  const supported = render(
    h(PrintedFormatRoute, {
      state: ready({ status: 'supported', reason: 'Verified admission is installed.' }),
      title: 'Innistrad',
      sourceCode: undefined,
      page: 'gallery',
      route: { mode: 'cards', sub: 'gallery', params: {} },
      onSetParams: vi.fn(),
    }),
  );
  expect(screen.queryByText(/Verified admission is installed/)).toBeNull();
  expect(screen.getByRole('searchbox', { name: 'Search cards' })).toBeTruthy();
  supported.unmount();
  render(
    h(PrintedFormatRoute, {
      state: ready(),
      title: 'Innistrad',
      sourceCode: undefined,
      page: 'gallery',
      route: { mode: 'cards', sub: 'gallery', params: {} },
      onSetParams: vi.fn(),
    }),
  );
  expect(screen.getByText('Full Forge admission is incomplete.')).toBeTruthy();
});

function transcript(seed: string, picks: readonly string[]): string {
  return JSON.stringify({
    mode: 'draft',
    transcript: {
      version: 1,
      formatId: prepared.format.id,
      fingerprint: prepared.fingerprint,
      seed,
      humanSeatIds: ['seat-1'],
      picks: { 'seat-1': picks },
    },
  });
}

it('lists an unfinished draft to continue and a finished one to open beside New draft', () => {
  const packs = prepared.openDraftPacks('draft/half');
  const first = packs[0]!.cards[0]!.physicalId;
  writeStored('mtg.printed.draft:isd:draft/half', transcript('draft/half', [first]));
  const whole = prepared
    .openDraftPacks('draft/done')
    .filter((pack) => pack.openedBy === 'seat-1')
    .reduce((total, pack) => total + pack.cards.length, 0);
  writeStored(
    'mtg.printed.draft:isd:draft/done',
    JSON.stringify({
      ...JSON.parse(
        transcript(
          'draft/done',
          Array.from({ length: whole }, (_, i) => `pick-${String(i)}`),
        ),
      ),
      deck: {
        selectedPhysicalIds: ['pick-0'],
        basics: { Plains: 0, Island: 0, Swamp: 0, Mountain: 0, Forest: 0 },
      },
    }),
  );
  writeStored(
    'mtg.printed.sealed:isd:pool/one',
    JSON.stringify({
      version: 1,
      mode: 'sealed',
      formatId: 'isd',
      fingerprint: prepared.fingerprint,
      seed: 'pool/one',
    }),
  );
  const onSetParams = vi.fn();
  render(
    h(PrintedFormatRoute, {
      state: ready(),
      title: 'Innistrad',
      sourceCode: undefined,
      page: 'draft',
      route: { mode: 'play', sub: 'draft', params: { source: 'printed:isd' } },
      onSetParams,
    }),
  );
  const saved = screen.getByRole('combobox', { name: 'Saved drafts' });
  expect(within(saved).getAllByRole('option')).toHaveLength(3);
  fireEvent.change(saved, { target: { value: 'draft/half' } });
  expect(onSetParams).toHaveBeenLastCalledWith({ seed: 'draft/half' });
  fireEvent.change(saved, { target: { value: 'draft/done' } });
  expect(onSetParams).toHaveBeenLastCalledWith({ seed: 'draft/done' });
  fireEvent.click(screen.getByRole('button', { name: 'New draft' }));
  expect(onSetParams).toHaveBeenCalledWith({ seed: expect.stringMatching(/^isd\/draft\//) });
});

it('lists saved sealed pools on the sealed page and nothing at all on a first visit', () => {
  const props = {
    state: ready(),
    title: 'Innistrad',
    sourceCode: undefined,
    page: 'sealed' as const,
    route: { mode: 'play' as const, sub: 'sealed' as const, params: {} },
    onSetParams: vi.fn(),
  };
  const first = render(h(PrintedFormatRoute, props));
  expect(screen.queryByRole('combobox', { name: /Saved/ })).toBeNull();
  expect(screen.getByRole('button', { name: 'New sealed' })).toBeTruthy();
  first.unmount();
  writeStored(
    'mtg.printed.sealed:isd:pool/two',
    JSON.stringify({
      version: 1,
      mode: 'sealed',
      formatId: 'isd',
      fingerprint: prepared.fingerprint,
      seed: 'pool/two',
      deck: { selectedPhysicalIds: [], basics: { Plains: 17, Island: 0, Swamp: 0, Mountain: 0, Forest: 0 } },
    }),
  );
  writeStored(
    'mtg.printed.sealed:isd:pool/stale',
    JSON.stringify({
      version: 1,
      mode: 'sealed',
      formatId: 'isd',
      fingerprint: 'b'.repeat(64),
      seed: 'pool/stale',
    }),
  );
  render(h(PrintedFormatRoute, props));
  const saved = screen.getByRole('combobox', { name: 'Saved sealed pools' });
  expect(within(saved).getAllByRole('option')).toHaveLength(2);
  fireEvent.change(saved, { target: { value: 'pool/two' } });
  expect(props.onSetParams).toHaveBeenLastCalledWith({ seed: 'pool/two' });
});
