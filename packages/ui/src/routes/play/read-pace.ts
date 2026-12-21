import { createElement, useCallback, useState } from 'react';
import type { ReactElement } from 'react';
import { OptionSheetSelect } from '../../app/OptionSheetSelect';
import type { ObjectView } from '@mtg/engine';
import type { Beat, GameState } from '@mtg/kernel';
import { readStored, writeStored } from '../deck/local-store';
import { STACK_HOLD_MS } from '../../motion/timing';
import { nameOf } from './naming';

export const READ_HOLD_MS = {
  off: 0,
  short: STACK_HOLD_MS,
  long: 6000,
  hold: null,
  learning: null,
} as const;
export type ReadPace = keyof typeof READ_HOLD_MS;
const STORE_KEY = 'mtg.play.read-pace';
export const READ_PACE_LABELS: Readonly<Record<ReadPace, string>> = {
  off: 'Off',
  short: 'Short · 1.5 seconds',
  long: 'Long · 6 seconds',
  hold: 'Until Continue',
  learning: 'Learning set (first time only)',
};

export const READ_PAUSE_NO_RESPONSE_NOTE = 'Reading pause only — no response available.';
export const LEARNING_FIRST_TIME_NOTE =
  'First time seeing this card — reading pause only, no response available.';

export function isReadPace(value: string | null): value is ReadPace {
  return value === 'off' || value === 'short' || value === 'long' || value === 'hold' || value === 'learning';
}

/**
 * Presentation-level key for a bot stack beat in a kernel game: identifies the
 * visible card/face, action kind, and chosen mode/alternate casting profile
 * without reading hidden face-down card identities or target-specific ids.
 */
export function kernelStackPresentationKey(
  beat: Extract<Beat, { readonly kind: 'stack' }>,
  state: GameState,
): string {
  const entry = state.stack.find((each) => each.oid === beat.oid);
  if (entry === undefined) return `stack:${beat.via}:${String(beat.oid)}`;
  const sourceOid = entry.ability?.sourceOid ?? entry.oid;
  const visibleName = nameOf(state, sourceOid);
  const parts: string[] = [`card:${visibleName}`, `via:${beat.via}`];
  if (entry.ability !== null) {
    parts.push(`ability:${String(entry.ability.index)}`);
  }
  if (entry.mode !== null) parts.push(`mode:${String(entry.mode)}`);
  if (entry.castingCost !== undefined) parts.push(`cost:${entry.castingCost}`);
  if (entry.kicked !== undefined && entry.kicked > 0) parts.push('kicked');
  if (entry.buyback === true) parts.push('buyback');
  if (entry.sagaChapter === true) parts.push('saga');
  return parts.join('|');
}

/**
 * Presentation-level key for a bot stack beat in a backend/bridge game: uses
 * only the projected public card/face name, stack item kind, and chosen modes.
 */
export function backendStackPresentationKey(top: ObjectView): string {
  const kind = top.stackItem?.kind ?? 'spell';
  const parts: string[] = [`card:${top.name}`, `kind:${kind}`];
  const modes = top.stackItem?.modes ?? [];
  if (modes.length > 0) parts.push(`modes:${modes.join(',')}`);
  if (kind !== 'spell' && top.stackItem !== undefined) {
    const summary = top.stackItem.description.replace(/\s+/gu, ' ').trim().slice(0, 80);
    if (summary.length > 0) parts.push(`ability:${summary}`);
  }
  return parts.join('|');
}

export interface ReadPacePreference {
  readonly pace: ReadPace;
  readonly setPace: (pace: ReadPace) => void;
}

export function writeReadPace(pace: ReadPace): boolean {
  return writeStored(STORE_KEY, pace);
}

export function useReadPace(defaultPace?: ReadPace): ReadPacePreference {
  const [pace, setState] = useState<ReadPace>(() => {
    if (defaultPace !== undefined) return defaultPace;
    const stored = readStored(STORE_KEY);
    return isReadPace(stored) ? stored : 'short';
  });
  const setPace = useCallback(
    (next: ReadPace): void => {
      if (defaultPace === undefined) {
        writeStored(STORE_KEY, next);
      }
      setState(next);
    },
    [defaultPace],
  );
  return { pace, setPace };
}

export function ReadPaceControl({ pace, setPace }: ReadPacePreference): ReactElement {
  return createElement(
    'label',
    { className: 'mtg-field' },
    'Card read time',
    createElement(OptionSheetSelect, {
      label: 'Card read time',
      value: pace,
      ariaDescription:
        'How long bot spells and abilities stay on the stack before an automatic pass. Learning set pauses only on the first unfamiliar card, face, or mode in a run. Continue ends the reading pause sooner and does not add a response window.',
      options: Object.entries(READ_PACE_LABELS).map(([value, label]) => ({ value, label })),
      onChange: (next: string): void => {
        if (isReadPace(next)) setPace(next);
      },
    }),
  );
}
