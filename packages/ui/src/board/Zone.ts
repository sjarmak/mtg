/**
 * The zone container every board region is built from.
 *
 * Items arrive as an explicit array rather than as `children` so "empty" is a
 * value the caller can be honest about: a battlefield with nothing on it says
 * so, instead of collapsing to a bare label.
 */
import { createElement } from 'react';
import type { ReactElement, ReactNode } from 'react';

export type ZoneTone = 'sunken' | 'rail';

/**
 * How the body arranges its items: `wrap` reflows onto as many rows as it needs,
 * `rail` keeps one row and scrolls, `board` stacks its items down the zone.
 * Separate from the tone, which is the zone's surface: the stack is on rail
 * paper and still wraps.
 *
 * `board` exists because a battlefield holds two things rather than n slots —
 * the cards in play, and the mana base in a row under them
 * (`../styles/board/lands.ts`, `LAND_TILE_HEIGHT_REM`) — and a body that laid its
 * items out as a row would put the two side by side.
 */
export type ZoneLayout = 'wrap' | 'rail' | 'board';

export interface ZoneProps {
  readonly label: string;
  readonly drawnLabel?: string;
  readonly items: readonly ReactNode[];
  /** Shown beside the label; omit when the item count is already the count. */
  readonly count?: number;
  readonly note?: string;
  readonly controls?: ReactNode;
  readonly tone?: ZoneTone;
  readonly layout?: ZoneLayout;
  readonly emptyText?: ReactNode;
  /** Receives the body element, for a caller that has to move its scroll (`./Hand.ts`). */
  readonly bodyRef?: (node: unknown) => void;
  /** Optional `data-*` attributes applied to the outer zone element. */
  readonly zoneAttributes?: Readonly<Record<string, string | undefined>>;
  /** Optional `data-*` attributes applied to the zone body element. */
  readonly bodyAttributes?: Readonly<Record<string, string | undefined>>;
}

export function Zone(props: ZoneProps): ReactElement {
  const count = props.count ?? props.items.length;
  const emptyText = props.emptyText ?? 'empty';
  // The chip is dropped when it would say what the sentence beside it says.
  // `mtg-dcxg.10`, from the 2026-08-23 sweep: an empty zone drew its name, then
  // a `0`, then a sentence, three statements of one fact in a column 46px wide.
  // Only when both are zero: a battlefield states its own `count`, and a seat
  // that controls a permanent drawn on the other side of the mat has a count
  // worth printing over a row holding nothing.
  const head = createElement(
    'div',
    { className: 'mtg-zone__head' },
    createElement('span', { className: 'mtg-zone__label' }, props.drawnLabel ?? props.label),
    count === 0 && props.items.length === 0
      ? null
      : createElement('span', { className: 'mtg-zone__count' }, String(count)),
    props.note === undefined ? null : createElement('span', { className: 'mtg-zone__note' }, props.note),
    props.controls ?? null,
  );
  const body =
    props.items.length === 0
      ? createElement('span', { className: 'mtg-zone__empty' }, emptyText)
      : createElement(
          'div',
          {
            className: 'mtg-zone__body',
            'data-layout': props.layout ?? 'wrap',
            ...(props.bodyAttributes ?? {}),
            ...(props.bodyRef === undefined ? {} : { ref: props.bodyRef }),
          },
          ...props.items,
        );
  return createElement(
    'section',
    {
      className: 'mtg-zone',
      'data-tone': props.tone ?? 'sunken',
      // Stated on the box, so a sheet can lay out around a zone holding nothing
      // rather than reserving the room its contents would have wanted. The
      // battlefields are the case that needed it: `../styles/board/fit.ts`.
      'data-empty': props.items.length === 0 ? 'true' : undefined,
      'aria-label': props.label,
      ...(props.zoneAttributes ?? {}),
    },
    head,
    body,
  );
}
