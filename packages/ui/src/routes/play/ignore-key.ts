/**
 * `I` ignores the focused permanent for stops, or stops ignoring it (issue 333).
 *
 * On the document for the reason `./pass-key.ts` gives for the pass, and with
 * the same refusals: a held key repeats nothing, a modifier means another
 * shortcut, and a text field keeps its letters. The card is the one the focus
 * ring is in, read through the slot key every card on the table writes
 * (`./inspect.ts`), so a card with no legal move right now can still be
 * ignored. A key that lands on no ignorable card does nothing.
 */
import { useEffect } from 'react';
import type { KeyPress } from './pass-key';
import { keyHost } from './pass-key';
import { inspectedKey } from './inspect';

/** The key, as a person reads it; the hint and the rail say it this way. */
export const IGNORE_KEY = 'I';

const TYPING: readonly string[] = ['INPUT', 'SELECT', 'TEXTAREA'];

function typing(target: unknown): boolean {
  if (typeof target !== 'object' || target === null) return false;
  const tag = (target as { readonly tagName?: unknown }).tagName;
  if (typeof tag === 'string' && TYPING.includes(tag.toUpperCase())) return true;
  return (target as { readonly isContentEditable?: unknown }).isContentEditable === true;
}

/**
 * Binds the key. `toggle` gets the slot key of the focused card and decides
 * whether that card can be ignored; null binds nothing.
 */
export function useIgnoreKey(toggle: ((key: string) => void) | null): void {
  useEffect((): (() => void) | undefined => {
    const host = keyHost();
    if (host === null || toggle === null) return undefined;
    const onKeyDown = (event: KeyPress): void => {
      if (event.key !== 'i' && event.key !== 'I') return;
      if (event.repeat === true || event.altKey === true) return;
      if (event.ctrlKey === true || event.metaKey === true) return;
      if (typing(event.target)) return;
      const key = inspectedKey(event.target);
      if (key === null) return;
      event.preventDefault?.();
      toggle(key);
    };
    host.addEventListener('keydown', onKeyDown);
    return (): void => {
      host.removeEventListener('keydown', onKeyDown);
    };
  }, [toggle]);
}
