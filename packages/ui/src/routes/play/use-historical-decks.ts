/**
 * Fetches and digest-verifies the staged offline historical tournament deck bundle
 * (`compiled-historical-decks.json`), returning `null` cleanly when absent.
 */
import { useEffect, useState } from 'react';
import { canonicalJson } from '@mtg/dsl';
import { CompiledHistoricalDecksSchema, type CompiledHistoricalDecks } from '../../lab/historical-decks';
import { sha256Text } from '../analysis/calibration-read';

export function useCompiledHistoricalDecks(url: string | undefined): CompiledHistoricalDecks | null {
  const [bundle, setBundle] = useState<CompiledHistoricalDecks | null>(null);
  useEffect(() => {
    setBundle(null);
    if (url === undefined) return;
    const controller = new AbortController();
    void fetch(url, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) return;
        const parsed = CompiledHistoricalDecksSchema.parse(await response.json());
        const digest = await sha256Text(canonicalJson(parsed.cards));
        if (parsed.contentCode !== `historical-decks-${digest}`) {
          throw new Error('Compiled historical tournament bundle digest mismatch');
        }
        if (!controller.signal.aborted) setBundle(parsed);
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          console.warn('Compiled historical tournament decks could not be loaded', error);
        }
      });
    return () => controller.abort();
  }, [url]);
  return bundle;
}
