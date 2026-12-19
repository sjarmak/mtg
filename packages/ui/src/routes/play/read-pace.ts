import { createElement, useCallback, useState } from 'react';
import type { ReactElement } from 'react';
import { readStored, writeStored } from '../deck/local-store';
import { STACK_HOLD_MS } from '../../motion/timing';

export const READ_HOLD_MS = { off: 0, short: STACK_HOLD_MS, long: 6000, hold: null } as const;
export type ReadPace = keyof typeof READ_HOLD_MS;
const STORE_KEY = 'mtg.play.read-pace';
const LABELS: Readonly<Record<ReadPace, string>> = {
  off: 'Off',
  short: 'Short · 1.5 seconds',
  long: 'Long · 6 seconds',
  hold: 'Until Continue',
};

export interface ReadPacePreference {
  readonly pace: ReadPace;
  readonly setPace: (pace: ReadPace) => void;
}

export function useReadPace(): ReadPacePreference {
  const [pace, setState] = useState<ReadPace>(() => {
    const stored = readStored(STORE_KEY);
    return stored === 'off' || stored === 'long' || stored === 'hold' ? stored : 'short';
  });
  const setPace = useCallback((next: ReadPace): void => {
    writeStored(STORE_KEY, next);
    setState(next);
  }, []);
  return { pace, setPace };
}

export function ReadPaceControl({ pace, setPace }: ReadPacePreference): ReactElement {
  return createElement(
    'label',
    { className: 'mtg-field' },
    'Card read time',
    createElement(
      'select',
      {
        className: 'mtg-select',
        value: pace,
        'aria-label': 'Card read time',
        'aria-description':
          'How long bot spells and abilities stay on the stack before an automatic pass. Continue ends the pause sooner. Your casts and game choices still require your input.',
        onChange: (event: { target: { value: string } }): void => {
          const next = event.target.value;
          if (next === 'off' || next === 'short' || next === 'long' || next === 'hold') setPace(next);
        },
      },
      ...Object.entries(LABELS).map(([value, label]) =>
        createElement('option', { key: value, value }, label),
      ),
    ),
  );
}
