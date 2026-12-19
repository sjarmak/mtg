/**
 * The one outer play surface used by every live rules engine.
 *
 * Rules adapters supply an already-wired table. This component owns only the
 * route furniture and interaction behavior that must not drift by backend:
 * toolbar placement, table sizing, inspection focus, disclosure focus parking,
 * and the Escape boundary for an open table interaction.
 */
import { createElement, useCallback, useLayoutEffect, useRef } from 'react';
import type {
  FocusEventHandler,
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent,
  PointerEvent,
  ReactElement,
  ReactNode,
  Ref,
} from 'react';
import { CardSlotPhonePlay } from '../../board/CardSlot';
import { asClosest, asFocusable } from './focus';
import { phoneCardKey } from './phone-card';

export interface PlayFrameProps {
  readonly table: ReactNode;
  readonly popover?: ReactNode;
  readonly phone?: boolean;
  readonly inert?: boolean;
  readonly toolbar?: ReactNode;
  readonly rootRef?: Ref<HTMLDivElement>;
  readonly onFocus?: FocusEventHandler<HTMLDivElement>;
  readonly onInspect?: (event: { readonly target: unknown; readonly currentTarget: unknown }) => void;
  readonly onInspectFull?: (event: { readonly target: unknown; readonly currentTarget: unknown }) => void;
  readonly inspectInertOnClick?: boolean;
  readonly onContextMenu?: (event: {
    readonly target: unknown;
    readonly currentTarget: unknown;
    preventDefault: () => void;
  }) => void;
  readonly onEscape?: (event: ReactKeyboardEvent<HTMLDivElement>) => void;
  /** Opens a card's full view (`./full-view.ts`); a double-tap arrives here too. */
  readonly onDoubleClick?: (event: { readonly target: unknown }) => void;
  readonly onTouchClick?: (event: MouseEvent) => void;
  readonly onPointerDownCapture?: (event: PointerEvent) => void;
  readonly onPointerMoveCapture?: (event: PointerEvent) => void;
  readonly onPointerUpCapture?: (event: PointerEvent) => void;
  readonly onPointerCancelCapture?: (event: PointerEvent) => void;
  readonly onDoubleClickCapture?: (event: MouseEvent) => void;
  /** Whether the viewer's hand is folded away (`./hand-collapse.ts`); the sheet reads it. */
  readonly handCollapsed?: boolean;
  /** Whether the command zone panels are folded away; the sheet reads it. */
  readonly commandCollapsed?: boolean;
  readonly projectionVersion?: number;
  readonly openingHand?: boolean;
}

export function PlayFrame(props: PlayFrameProps): ReactElement {
  const root = useRef<HTMLDivElement | null>(null);
  const { rootRef } = props;
  const attach = useCallback(
    (node: HTMLDivElement | null): void => {
      root.current = node;
      if (typeof rootRef === 'function') rootRef(node);
      else if (rootRef !== null && rootRef !== undefined) rootRef.current = node;
    },
    [rootRef],
  );
  useLayoutEffect(() => {
    const main = asClosest(root.current)?.closest('.mtg-shell__main');
    if (typeof main === 'object' && main !== null && 'scrollTop' in main) main.scrollTop = 0;
  }, []);
  return createElement(
    'div',
    {
      className: 'mtg-play',
      'data-play-frame': 'shared',
      'data-phone-play': props.phone === true ? 'true' : undefined,
      'data-opening-hand': props.openingHand === true ? 'true' : undefined,
      ref: attach,
      tabIndex: -1,
      inert: props.inert === true ? true : undefined,
      ...(props.onFocus === undefined ? {} : { onFocus: props.onFocus }),
      ...(props.onContextMenu === undefined ? {} : { onContextMenu: props.onContextMenu }),
      onContextMenuCapture: (event: MouseEvent): void => {
        if (props.phone !== true || phoneCardKey(event.target) === null) return;
        event.preventDefault();
        event.stopPropagation();
      },
      ...(props.onDoubleClick === undefined ? {} : { onDoubleClick: props.onDoubleClick }),
      onPointerDownCapture: props.onPointerDownCapture,
      onPointerMoveCapture: props.onPointerMoveCapture,
      onPointerUpCapture: props.onPointerUpCapture,
      onPointerCancelCapture: props.onPointerCancelCapture,
      onDoubleClickCapture: props.onDoubleClickCapture,
      ...(props.handCollapsed === true ? { 'data-hand': 'shut' } : {}),
      ...(props.commandCollapsed === true ? { 'data-command': 'shut' } : {}),
      onClickCapture: (event: MouseEvent): void => {
        props.onTouchClick?.(event);
        if (event.isPropagationStopped()) return;
        const pressed = asClosest(event.target);
        if (pressed === null) return;
        if (pressed.closest('[data-inspect-full]') !== null) {
          event.stopPropagation();
          props.onInspectFull?.(event);
          return;
        }
        if (pressed.closest('[data-inspect-card]') === null) return;
        event.stopPropagation();
        props.onInspect?.(event);
      },
      onClick: (event: {
        readonly detail: number;
        readonly target: unknown;
        readonly currentTarget: unknown;
      }): void => {
        const pressed = asClosest(event.target);
        if (
          props.inspectInertOnClick === true &&
          pressed?.closest('.mtg-slot > .mtg-card[data-interactive="false"]') !== null &&
          pressed !== null
        ) {
          props.onInspectFull?.(event);
          return;
        }
        if (event.detail === 0) return;
        if (pressed === null || pressed.closest('[aria-expanded]') === null) return;
        asFocusable(event.currentTarget)?.focus();
      },
      onKeyDown: (event: ReactKeyboardEvent<HTMLDivElement>): void => {
        if (event.key === 'Escape') props.onEscape?.(event);
      },
    },
    props.toolbar ?? null,
    createElement(
      'div',
      {
        className: 'mtg-play__table',
        role: 'region',
        'aria-label': 'Game table',
        ...(props.projectionVersion === undefined
          ? {}
          : { 'data-projection-version': props.projectionVersion }),
      },
      createElement(CardSlotPhonePlay.Provider, { value: props.phone === true }, props.table),
    ),
    props.popover ?? null,
  );
}
