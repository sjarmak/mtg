import { useEffect, useState } from 'react';
import type { PrintedCardPresentation } from '@mtg/printed-card';
import { everyPresentation } from '../../lab/printed-presentation-source';
import type { PrintedPresentationSource } from '../../lab/printed-presentation-source';

export type EveryPresentation =
  | { readonly status: 'absent' }
  | { readonly status: 'loading'; readonly cardCount: number }
  | { readonly status: 'ready'; readonly cards: readonly PrintedCardPresentation[] }
  | { readonly status: 'failed'; readonly cardCount: number; readonly message: string };

const ABSENT: EveryPresentation = { status: 'absent' };

function moreFaces(cardCount: number): string {
  return `${cardCount.toLocaleString('en-US')} more card ${cardCount === 1 ? 'face' : 'faces'}`;
}

export function everyPresentationNote(state: EveryPresentation): string | null {
  if (state.status === 'loading') return `Loading ${moreFaces(state.cardCount)}…`;
  if (state.status === 'failed') {
    return `${moreFaces(state.cardCount)} could not be loaded: ${state.message}`;
  }
  return null;
}

export function useEveryPresentation(source: PrintedPresentationSource | undefined): EveryPresentation {
  const [held, setHeld] = useState<{
    readonly source: PrintedPresentationSource;
    readonly outcome: EveryPresentation;
  } | null>(null);
  useEffect(() => {
    if (source === undefined) return;
    let active = true;
    everyPresentation(source).then(
      (cards) => {
        if (active) setHeld({ source, outcome: { status: 'ready', cards } });
      },
      (cause: unknown) => {
        if (!active) return;
        setHeld({
          source,
          outcome: {
            status: 'failed',
            cardCount: source.cardCount,
            message: cause instanceof Error ? cause.message : String(cause),
          },
        });
      },
    );
    return (): void => {
      active = false;
    };
  }, [source]);
  if (source === undefined) return ABSENT;
  return held?.source === source ? held.outcome : { status: 'loading', cardCount: source.cardCount };
}
