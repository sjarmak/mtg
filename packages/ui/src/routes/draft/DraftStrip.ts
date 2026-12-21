import { createElement } from 'react';
import type { ReactElement, RefObject } from 'react';
import { clockLabel, clockText, PICK_CLOCK_WARNING_SECONDS } from './pick-clock';
import type { PackSortMode } from './pack-order';
import type { DraftRatingMode } from './rating-switch';
import { SET_GUIDE_BUTTON_LABEL } from './SetGuideSheet';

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

function compactRemainingLabel(packSize: number): string {
  return `${String(packSize)} left`;
}

const RATING_MODE_OPTIONS: readonly {
  readonly value: DraftRatingMode;
  readonly label: string;
  readonly title: string;
}[] = [
  { value: 'global', label: 'Global', title: 'True 0–5 global format power ratings' },
  { value: 'recs', label: 'Recs', title: 'Pool-adjusted draft pick recommendations' },
  { value: 'off', label: 'Off', title: 'Hide rating numbers' },
];

function orderLabel(props: {
  readonly hasRatingSource: boolean;
  readonly ratingSource: string | null;
  readonly ratingMode: DraftRatingMode;
}): string | null {
  if (!props.hasRatingSource) return null;
  if (props.ratingMode === 'off') return 'Rarest first';
  if (props.ratingSource === null) return null;
  return props.ratingMode === 'recs'
    ? `${props.ratingSource}: pool-adjusted recs first`
    : `${props.ratingSource}: best rated first`;
}

export interface DraftStripMeta {
  /** Overrides `Pack N · Pick M` (e.g., `Pack 1/18 · Pick 1/2` in Supreme Draft). */
  readonly packLabel?: string;
  /** Short format/set badge (e.g., `Chaos · Magic 2011`). */
  readonly modeNote?: string;
  /** Replaces `passing left` / `passing right` (e.g., `pick 2, discard rest`). */
  readonly passNote?: string;
  /** Compact mobile replacement for the pass/remaining note. */
  readonly compactNote?: string;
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
  readonly ratingMode: DraftRatingMode;
  readonly onRatingModeChange: (mode: DraftRatingMode) => void;
  readonly sortMode?: PackSortMode;
  readonly onSortChange?: (mode: PackSortMode) => void;
  readonly onNewDraft: () => void;
  /** Returns to the Draft lobby without discarding the saved in-progress draft. */
  readonly onBack?: () => void;
  /** Coarse-pointer touch layout: compact labels and pills so the pack starts higher. */
  readonly touch?: boolean;
  /** Seconds left on this pick, or null while the clock is off (`./pick-clock.ts`). */
  readonly clock: number | null;
  readonly onToggleClock: () => void;
  /** Opens the optional Set Guide sheet mid-pack without losing current pick state. */
  readonly onOpenSetGuide?: () => void;
  /** Optional format-specific strip metadata for Chaos Draft and Supreme Draft. */
  readonly stripMeta?: DraftStripMeta;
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
  const touch = props.touch === true;
  const meta = props.stripMeta;
  const titleText = meta?.packLabel ?? packLabel(props.next);
  const passText = meta?.passNote ?? direction(props.next.round);
  const statusNote = touch
    ? (meta?.compactNote ?? compactRemainingLabel(props.next.packSize))
    : `${remainingLabel(props.next.packSize)} · ${passText}`;
  const ratingsActive = props.ratingMode !== 'off';
  const sortMode = props.sortMode ?? 'rarity';
  const sortOptions: readonly { readonly value: PackSortMode; readonly label: string }[] = [
    { value: 'rarity', label: 'Rarity' },
    { value: 'color', label: 'Color' },
    ...(props.hasRatingSource && ratingsActive ? [{ value: 'rating' as const, label: 'Rating' }] : []),
  ];
  return createElement(
    'div',
    { className: 'mtg-strip', 'aria-live': 'polite' },
    props.onBack === undefined
      ? null
      : createElement(
          'button',
          {
            type: 'button',
            className: 'mtg-btn mtg-draft__back',
            'aria-label': 'Back to Draft',
            onClick: props.onBack,
          },
          '‹ Draft',
        ),
    createElement('span', { className: 'mtg-strip__title' }, titleText),
    meta?.modeNote === undefined
      ? null
      : createElement('span', { className: 'mtg-strip__note mtg-draft__mode-note' }, meta.modeNote),
    props.clock === null ? null : countdown(props.clock),
    createElement('span', { className: 'mtg-strip__note' }, statusNote),
    touch ? null : createElement('span', { className: 'mtg-strip__note' }, `${String(props.taken)} drafted`),
    props.onSortChange === undefined
      ? null
      : createElement(
          'div',
          { className: 'mtg-draft__sort', role: 'group', 'aria-label': 'Sort pack by' },
          ...sortOptions.map((option) =>
            createElement(
              'button',
              {
                key: option.value,
                type: 'button',
                className: 'mtg-btn mtg-draft__sort-pill',
                'aria-pressed': sortMode === option.value,
                onClick: (): void => props.onSortChange?.(option.value),
              },
              option.label,
            ),
          ),
        ),
    createElement('span', { className: 'mtg-strip__spacer' }),
    !props.hasAdvice
      ? null
      : createElement(
          'button',
          {
            type: 'button',
            className: 'mtg-btn',
            'aria-label': 'Review advice',
            onClick: (): void => {
              if (props.viewerCollapsed) {
                props.onExpandViewer();
                return;
              }
              const body = (props.surface.current as unknown as AdviceJumpTarget | null)?.querySelector(
                '.mtg-rail__body',
              );
              body?.scrollIntoView({ block: 'start', inline: 'nearest' });
              body?.focus({ preventScroll: true });
            },
          },
          touch ? 'Advice' : 'Review advice',
        ),
    props.onOpenSetGuide === undefined
      ? null
      : createElement(
          'button',
          {
            type: 'button',
            className: 'mtg-btn mtg-draft__guide-btn',
            'aria-haspopup': 'dialog',
            onClick: props.onOpenSetGuide,
          },
          SET_GUIDE_BUTTON_LABEL,
        ),
    !props.hasRatingSource
      ? null
      : createElement(
          'div',
          { className: 'mtg-draft__ratings', role: 'group', 'aria-label': 'Ratings mode' },
          ...RATING_MODE_OPTIONS.map((option) =>
            createElement(
              'button',
              {
                key: option.value,
                type: 'button',
                className: 'mtg-btn mtg-draft__rating-pill',
                'aria-pressed': props.ratingMode === option.value,
                title: option.title,
                onClick: (): void => props.onRatingModeChange(option.value),
              },
              option.label,
            ),
          ),
        ),
    createElement(
      'details',
      { className: 'mtg-draft__details' },
      createElement('summary', null, 'Details'),
      createElement(
        'div',
        { className: 'mtg-strip__setup' },
        touch
          ? createElement(
              'span',
              { className: 'mtg-strip__note' },
              `${passText} · ${String(props.taken)} drafted`,
            )
          : null,
        order === null ? null : createElement('span', { className: 'mtg-strip__note' }, order),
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
    ),
  );
}
