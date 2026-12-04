/**
 * Forge's own sentence for one log event, object numbers and all.
 *
 * The event's `text` is what a player reads and names no object number, so a
 * test that has to tell one instance of a card from another reads the sentence
 * the bridge kept in `detail`, which is this backend's own payload.
 */
import type { EngineEvent } from '@mtg/engine';

export function forgeText(event: EngineEvent): string {
  const detail = event.detail;
  if (typeof detail === 'object' && detail !== null && 'forgeText' in detail) {
    const text: unknown = detail.forgeText;
    if (typeof text === 'string') return text;
  }
  throw new Error(`Forge log event ${String(event.seq)} carries no Forge sentence`);
}
