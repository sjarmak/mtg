import { createElement } from 'react';
import type { ReactElement, RefObject } from 'react';
import { clockLabel, clockText, PICK_CLOCK_WARNING_SECONDS } from './pick-clock';

interface AdviceJumpTarget {
  querySelector(selector: string): AdviceJumpTarget | null;
  scrollIntoView(options: { block: 'start'; inline: 'nearest' }): void;
  focus(options: { preventScroll: boolean }): void;
}

function direction(round: number): string {
  return round % 2 === 1 ? 'passing left' : 'passing right';
}

function packLabel(next: { readonly round: number; readonly pickNumber: number }): string {
  return `Pack ${String(next.round)} · Pick ${String(next.pickNumber)}`;
}

function remainingLabel(packSize: number): string {
  return `${String(packSize)} ${packSize === 1 ? 'card' : 'cards'} remaining`;
}

function orderLabel(props: {
  readonly hasRatingSource: boolean;
  readonly ratingSource: string | null;
  readonly ratingsEnabled: boolean;
}): string | null {
  if (!props.hasRatingSource) return null;
  if (!props.ratingsEnabled) return 'Rarest first';
  return props.ratingSource === null ? null : `${props.ratingSource}: best rated first`;
}

export interface DraftStripProps {
  readonly next: { readonly round: number; readonly pickNumber: number; readonly packSize: number };
  readonly taken: number;
  readonly hasAdvice: boolean;
  readonly viewerCollapsed: boolean;
  readonly onExpandViewer: () => void;
  readonly surface: RefObject<HTMLDivElement | null>;
  readonly hasRatingSource: boolean;
  readonly ratingSource: string | null;
  readonly ratingsEnabled: boolean;
  readonly onToggleRatings: () => void;
  readonly onNewDraft: () => void;
  /** Seconds left on this pick, or null while the clock is off (`./pick-clock.ts`). */
  readonly clock: number | null;
  readonly onToggleClock: () => void;
}

/** The countdown, beside the pack's own label because both say where this pick stands. */
function countdown(seconds: number): ReactElement {
  return createElement(
    'span',
    {
      className: 'mtg-strip__note mtg-draft__clock',
      role: 'timer',
      // The strip is a polite live region for the pack label; a countdown read
      // aloud every second would drown it.
      'aria-live': 'off',
      'aria-label': clockLabel(seconds),
      ...(seconds <= PICK_CLOCK_WARNING_SECONDS ? { 'data-warning': 'true' } : {}),
    },
    clockText(seconds),
  );
}

export function DraftStrip(props: DraftStripProps): ReactElement {
  const order = orderLabel(props);
  return createElement(
    'div',
    { className: 'mtg-strip', 'aria-live': 'polite' },
    createElement('span', { className: 'mtg-strip__title' }, packLabel(props.next)),
    props.clock === null ? null : countdown(props.clock),
    createElement(
      'span',
      { className: 'mtg-strip__note' },
      `${remainingLabel(props.next.packSize)} · ${direction(props.next.round)}`,
    ),
    createElement('span', { className: 'mtg-strip__note' }, `${String(props.taken)} drafted`),
    order === null ? null : createElement('span', { className: 'mtg-strip__note' }, order),
    createElement('span', { className: 'mtg-strip__spacer' }),
    !props.hasAdvice
      ? null
      : createElement(
          'button',
          {
            type: 'button',
            className: 'mtg-btn',
            onClick: (): void => {
              if (props.viewerCollapsed) {
                props.onExpandViewer();
                return;
              }
              const tabs = (props.surface.current as unknown as AdviceJumpTarget | null)?.querySelector(
                '.mtg-rail__tabs',
              );
              tabs?.scrollIntoView({ block: 'start', inline: 'nearest' });
              tabs?.querySelector('button')?.focus({ preventScroll: true });
            },
          },
          'Review advice',
        ),
    createElement(
      'div',
      { className: 'mtg-strip__setup' },
      !props.hasRatingSource
        ? null
        : createElement(
            'button',
            {
              type: 'button',
              className: 'mtg-btn',
              'aria-pressed': props.ratingsEnabled,
              onClick: props.onToggleRatings,
            },
            props.ratingsEnabled ? 'Hide ratings' : 'Show ratings',
          ),
      createElement(
        'button',
        {
          type: 'button',
          className: 'mtg-btn',
          'aria-pressed': props.clock !== null,
          onClick: props.onToggleClock,
        },
        props.clock === null ? 'Timed picks: off' : 'Timed picks: on',
      ),
      createElement(
        'button',
        { type: 'button', className: 'mtg-btn', onClick: props.onNewDraft },
        'New draft',
      ),
    ),
  );
}
