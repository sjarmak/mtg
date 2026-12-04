import { createElement, useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import type { PlayerId } from '@mtg/kernel';
import type { OpeningRoll } from './opening-roll';
import { finalRound, openingRollText, ROLL_MS } from './opening-roll';
import type { SeatNames } from './position';

export const ROLL_LABEL = 'Roll for first';
export const SKIP_ROLL_LABEL = 'Skip the roll';
export const BEGIN_LABEL = 'Begin';
type Phase = 'ready' | 'rolling' | 'settled';

export interface OpeningRollProps {
  readonly roll: OpeningRoll;
  readonly names: SeatNames;
  readonly viewer: PlayerId;
  readonly onDone: () => void;
}

type Tint = 'purple' | 'pink';

const FILMSTRIPS = {
  pink: new URL('./d20-pink.webp', import.meta.url).href,
  purple: new URL('./d20-purple.webp', import.meta.url).href,
};

function die(value: number, tint: Tint): ReactElement {
  return createElement(
    'div',
    { className: 'mtg-d20-stage', 'data-tint': tint, 'aria-hidden': true },
    // Mount the strip on the ready screen, so the first tap need not fetch it.
    createElement('img', { className: 'mtg-d20__strip', src: FILMSTRIPS[tint], alt: '', draggable: false }),
    createElement('span', { className: 'mtg-d20__pip' }, String(value)),
  );
}

export function OpeningRollBeat(props: OpeningRollProps): ReactElement {
  const { roll, names, viewer, onDone } = props;
  const [phase, setPhase] = useState<Phase>('ready');
  // Animate the deciding faces once. Ties still count in the result, but do not delay it.
  const pair = finalRound(roll);
  const opponent: PlayerId = viewer === 0 ? 1 : 0;

  useEffect(() => {
    if (phase !== 'rolling') return;
    const timer = setTimeout(() => setPhase('settled'), ROLL_MS);
    return () => clearTimeout(timer);
  }, [phase]);
  const settle = (): void => setPhase('settled');

  const sentence =
    phase === 'ready'
      ? 'Roll a twenty-sided die against the bot. The higher roll plays first.'
      : phase === 'rolling'
        ? 'Rolling.'
        : openingRollText(roll, names);

  return createElement(
    'section',
    {
      className: 'mtg-opening-roll',
      role: 'dialog',
      'aria-modal': true,
      'aria-labelledby': 'mtg-opening-roll-title',
      'data-phase': phase,
      style: { '--d20-roll-time': `${String(ROLL_MS)}ms` },
      onClick: phase === 'rolling' ? settle : undefined,
    },
    createElement(
      'h2',
      { id: 'mtg-opening-roll-title', className: 'mtg-opening-roll__title' },
      'Who plays first',
    ),
    createElement(
      'div',
      { className: 'mtg-opening-roll__table' },
      createElement(
        'div',
        { className: 'mtg-opening-roll__seat', 'data-seat': 'opponent' },
        createElement('p', { className: 'mtg-opening-roll__name' }, names[opponent]),
        die(pair[opponent], 'pink'),
      ),
      createElement(
        'div',
        { className: 'mtg-opening-roll__seat', 'data-seat': 'viewer' },
        die(pair[viewer], 'purple'),
        createElement('p', { className: 'mtg-opening-roll__name' }, names[viewer]),
      ),
    ),
    createElement('p', { className: 'mtg-opening-roll__sentence', role: 'status' }, sentence),
    createElement(
      'div',
      { className: 'mtg-opening-roll__actions' },
      phase === 'ready'
        ? createElement(
            'button',
            {
              type: 'button',
              className: 'mtg-btn',
              'data-variant': 'primary',
              onClick: () => setPhase('rolling'),
            },
            ROLL_LABEL,
          )
        : phase === 'settled'
          ? createElement(
              'button',
              { type: 'button', className: 'mtg-btn', 'data-variant': 'primary', onClick: onDone },
              BEGIN_LABEL,
            )
          : createElement(
              'button',
              { type: 'button', className: 'mtg-btn', onClick: settle },
              SKIP_ROLL_LABEL,
            ),
    ),
  );
}
