// @vitest-environment jsdom
import { createElement as h } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { presentationShardOf } from '@mtg/printed-card';
import type { PrintedCardPresentation } from '@mtg/printed-card';
import type { PrintedPresentationSource } from '../../src/lab/printed-presentation-source';
import { useShardPrintings, wantedPresentationShards } from '../../src/routes/play/shard-printings';
import { presentation } from '../support/presentation-fixture';

afterEach(cleanup);

const SHARD_COUNT = 8;
const CARDS = Array.from({ length: 64 }, (_unused, index) =>
  presentation(index + 1, `Probe ${String(index)}`),
);
const shardOf = (name: string): number => presentationShardOf(name, SHARD_COUNT);
const heldIn = (shard: number): readonly PrintedCardPresentation[] =>
  CARDS.filter((card) => shardOf(card.name) === shard);

function namesApart(wanted: number): readonly string[] {
  const names = new Map<number, string>();
  for (const card of CARDS) {
    if (!names.has(shardOf(card.name))) names.set(shardOf(card.name), card.name);
    if (names.size === wanted) break;
  }
  return [...names.values()];
}

function source(
  shard: (shard: number) => Promise<readonly PrintedCardPresentation[]> = async (number) => heldIn(number),
): PrintedPresentationSource & {
  readonly shard: ReturnType<typeof vi.fn<(shard: number) => Promise<readonly PrintedCardPresentation[]>>>;
} {
  return { cardCount: CARDS.length, shardCount: SHARD_COUNT, shard: vi.fn(shard) };
}

function Probe(props: {
  readonly source: PrintedPresentationSource | undefined;
  readonly names: readonly string[];
}): ReturnType<typeof h> {
  const printings = useShardPrintings(props.source, props.names);
  return h(
    'p',
    { 'data-testid': 'probe' },
    `${String(printings.cards.length)} faces; failure: ${printings.failure ?? 'none'}; ${printings.cards
      .map((card) => card.name)
      .join('|')}`,
  );
}

const shown = (): string =>
  (screen.getByTestId('probe') as unknown as { readonly textContent?: string | null }).textContent ?? '';

describe('wanted presentation shards', () => {
  it('names each shard once, in order, however many names land in it', () => {
    const [first, second] = namesApart(2);
    const wanted = wantedPresentationShards([second!, first!, second!.toUpperCase(), first!], SHARD_COUNT);
    expect(wanted).toEqual([shardOf(first!), shardOf(second!)].sort((left, right) => left - right));
    expect(wantedPresentationShards([], SHARD_COUNT)).toEqual([]);
  });
});

describe('printings read from presentation shards', () => {
  it('fetches nothing without a source or without a name to look up', () => {
    const held = source();
    const view = render(h(Probe, { source: held, names: [] }));
    expect(shown()).toContain('0 faces; failure: none');
    view.rerender(h(Probe, { source: undefined, names: ['Probe 1'] }));
    expect(shown()).toContain('0 faces; failure: none');
    expect(held.shard).not.toHaveBeenCalled();
  });

  it('gathers the shard of every name on the table, and only adds a shard when a new name needs one', async () => {
    const [first, second, third] = namesApart(3);
    const held = source();
    const view = render(h(Probe, { source: held, names: [first!, second!] }));
    await waitFor(() => {
      expect(shown()).toContain(first!);
      expect(shown()).toContain(second!);
    });
    expect(held.shard.mock.calls.map(([shard]) => shard).sort()).toEqual(
      [shardOf(first!), shardOf(second!)].sort(),
    );
    expect(shown()).toContain(
      `${String(heldIn(shardOf(first!)).length + heldIn(shardOf(second!)).length)} faces; failure: none`,
    );

    view.rerender(h(Probe, { source: held, names: [second!, first!] }));
    expect(held.shard).toHaveBeenCalledTimes(2);

    view.rerender(h(Probe, { source: held, names: [first!, second!, third!] }));
    await waitFor(() => {
      expect(shown()).toContain(third!);
    });
    expect(shown()).toContain(first!);
    expect(held.shard.mock.calls.map(([shard]) => shard)).toContain(shardOf(third!));
  });

  it('keeps the faces it holds when a name leaves the table', async () => {
    const [first, second] = namesApart(2);
    const held = source();
    const view = render(h(Probe, { source: held, names: [first!, second!] }));
    await waitFor(() => {
      expect(shown()).toContain(second!);
    });
    view.rerender(h(Probe, { source: held, names: [first!] }));
    expect(shown()).toContain(second!);
  });

  it('says why a shard did not arrive, and asks for it again when the table next changes', async () => {
    const [first, second] = namesApart(2);
    let refuse = true;
    const held = source(async (shard) => {
      if (refuse && shard === shardOf(first!)) throw new Error('the connection dropped');
      return heldIn(shard);
    });
    const view = render(h(Probe, { source: held, names: [first!] }));
    await waitFor(() => {
      expect(shown()).toContain('failure: the connection dropped');
    });
    expect(shown()).toContain('0 faces');

    refuse = false;
    view.rerender(h(Probe, { source: held, names: [first!, second!] }));
    await waitFor(() => {
      expect(shown()).toContain(first!);
      expect(shown()).toContain(second!);
    });
    expect(shown()).toContain('failure: none');
    expect(held.shard.mock.calls.filter(([shard]) => shard === shardOf(first!))).toHaveLength(2);
  });

  it("drops one format's faces when the table moves to another source", async () => {
    const [first] = namesApart(1);
    const held = source();
    const view = render(h(Probe, { source: held, names: [first!] }));
    await waitFor(() => {
      expect(shown()).toContain(first!);
    });
    const other = source(async () => []);
    view.rerender(h(Probe, { source: other, names: [first!] }));
    expect(shown()).toContain('0 faces; failure: none');
    await waitFor(() => {
      expect(other.shard).toHaveBeenCalledWith(shardOf(first!));
    });
    expect(shown()).toContain('0 faces; failure: none');
  });
});
