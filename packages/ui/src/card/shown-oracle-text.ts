import { renderOracleText } from '@mtg/dsl';
import type { Card } from '@mtg/dsl';
import type { CardArt } from './ArtSlot';

/** Rules text as players read it: a printed card's pinned Oracle text (empty when the frame has none), else the DSL rendering. */
export function shownOracleText(card: Card, art: CardArt | null | undefined): string {
  const frame = art?.printedFrame;
  return frame === undefined ? renderOracleText(card) : (frame.oracleText ?? '');
}
