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
  ReactElement,
  ReactNode,
  Ref,
} from 'react';
import { asClosest, asFocusable } from './focus';

export interface PlayFrameProps {
  readonly table: ReactNode;
  readonly toolbar?: ReactNode;
  readonly rootRef?: Ref<HTMLDivElement>;
  readonly onFocus?: FocusEventHandler<HTMLDivElement>;
  readonly onInspect?: (event: { readonly target: unknown; readonly currentTarget: unknown }) => void;
  readonly inspectInertOnClick?: boolean;
  readonly onContextMenu?: (event: {
    readonly target: unknown;
    readonly currentTarget: unknown;
    preventDefault: () => void;
  }) => void;
  readonly onEscape?: (event: ReactKeyboardEvent<HTMLDivElement>) => void;
  readonly projectionVersion?: number;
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
      ref: attach,
      tabIndex: -1,
      ...(props.onFocus === undefined ? {} : { onFocus: props.onFocus }),
      ...(props.onContextMenu === undefined ? {} : { onContextMenu: props.onContextMenu }),
      onClickCapture: (event: {
        readonly target: unknown;
        readonly currentTarget: unknown;
        stopPropagation: () => void;
      }): void => {
        const pressed = asClosest(event.target);
        if (pressed === null || pressed.closest('[data-inspect-card]') === null) return;
        event.stopPropagation();
        props.onInspect?.(event);
      },
      onClick: (event: {
        readonly detail: number;
        readonly target: unknown;
        readonly currentTarget: unknown;
      }): void => {
        if (event.detail === 0) return;
        const pressed = asClosest(event.target);
        if (props.inspectInertOnClick === true && pressed?.closest('.mtg-card[data-interactive="false"]')) {
          props.onInspect?.(event);
        }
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
      props.table,
    ),
  );
}
