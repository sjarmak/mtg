// @vitest-environment jsdom
import { createElement as h } from 'react';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';
import {
  hasStaticAsset,
  isStaticClient,
  setStaticClientForTest,
  staticAssetUrl,
} from '../../src/net/static-client';
import { useGatewayReadiness } from '../../src/net/gateway-readiness';
import { useTableServer } from '../../src/net/invite';
import { useShelf } from '../../src/routes/deck/use-shelf';
import { DesignRoute } from '../../src/routes/design/DesignRoute';
import type { DesignRouteProps } from '../../src/routes/design/DesignRoute';
import { useBuiltDecks, useShelfPresence } from '../../src/routes/play/built-decks';

interface NodeLike {
  getAttribute(name: string): string | null;
  querySelector(selector: string): NodeLike | null;
}

const Design = DesignRoute as (props: DesignRouteProps) => ReactElement;

afterEach(() => {
  cleanup();
  setStaticClientForTest(undefined, undefined);
  vi.restoreAllMocks();
});

function ProbeHarness() {
  const table = useTableServer('/api');
  const gateway = useGatewayReadiness('modern');
  const presence = useShelfPresence();
  const shelf = useShelf();
  const built = useBuiltDecks([]);
  return h('div', {
    'data-table': table.running,
    'data-gateway': gateway.status,
    'data-presence': String(presence),
    'data-shelf': String(shelf.variations.length),
    'data-built': String(built.decks.length),
  });
}

describe('static-client asset and probe guards', () => {
  it('filters unbundled manifest URLs only when static client mode is active', () => {
    expect(isStaticClient()).toBe(false);
    expect(staticAssetUrl('analysis.json')).toBe('analysis.json');
    expect(hasStaticAsset('replay.slice.jsonl')).toBe(true);

    setStaticClientForTest(true, ['set.json', 'sets/index.json', 'curated-momir.json']);
    expect(isStaticClient()).toBe(true);
    expect(staticAssetUrl('./set.json')).toBe('./set.json');
    expect(staticAssetUrl('sets/index.json')).toBe('sets/index.json');
    expect(staticAssetUrl('analysis.json')).toBeUndefined();
    expect(staticAssetUrl('replay.events.jsonl')).toBeUndefined();
    expect(staticAssetUrl(undefined)).toBeUndefined();
  });

  it('skips backend API probes when static client mode is active', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    setStaticClientForTest(true, ['set.json']);

    const { container } = render(h('div', null, h(ProbeHarness), h(Design, { quietMs: 10 })));
    await waitFor(() => {
      const probe = (container as unknown as NodeLike).querySelector('[data-table]');
      expect(probe?.getAttribute('data-table')).toBe('none');
      expect(probe?.getAttribute('data-gateway')).toBe('unknown');
      expect(probe?.getAttribute('data-presence')).toBe('false');
    });
    await new Promise((resolve) => setTimeout(resolve, 40));

    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
