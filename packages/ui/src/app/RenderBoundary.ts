/**
 * The floor under every route: a render that throws shows the player what
 * failed instead of a white page.
 *
 * React unmounts the whole tree when a render throws and nothing catches it,
 * so one object a view cannot draw used to take the shell, the bar and every
 * way back with it. A Legacy Cube table went white at an end step that way,
 * on a face-down permanent the board could not present. The boundary sits
 * inside the shell, so the bar and the mode switch stay, and it is keyed by
 * route, so moving to another screen starts that screen fresh. `Try again`
 * redraws the same route, which is what a live table wants once the next
 * position arrives.
 *
 * A boundary can also sit lower, around one game, with `onRetry`: the owner of
 * the game is told before the redraw, so it can put back the last position
 * that drew. The route-level boundary unmounts the game it catches, so a
 * retry there deals a new game; a game's own boundary keeps it.
 *
 * React offers this only as a class component; there is no hook for it.
 */
import { Component, createElement } from 'react';
import type { ErrorInfo, ReactNode } from 'react';

export const RENDER_FAILED_HEADING = 'This screen hit an error and could not be drawn';
export const RENDER_RETRY_LABEL = 'Try again';

interface RenderBoundaryProps {
  readonly children?: ReactNode;
  /** Runs when `Try again` is pressed, before the children are drawn again. */
  readonly onRetry?: (() => void) | undefined;
}

interface RenderBoundaryState {
  readonly failure: Error | null;
}

function asError(cause: unknown): Error {
  return cause instanceof Error ? cause : new Error(String(cause));
}

export class RenderBoundary extends Component<RenderBoundaryProps, RenderBoundaryState> {
  override state: RenderBoundaryState = { failure: null };

  static getDerivedStateFromError(cause: unknown): RenderBoundaryState {
    return { failure: asError(cause) };
  }

  override componentDidCatch(cause: unknown, info: ErrorInfo): void {
    // The console keeps the stack and the component path; the page keeps the message.
    console.error(asError(cause), info.componentStack);
  }

  override render(): ReactNode {
    const failure = this.state.failure;
    if (failure === null) return this.props.children;
    return createElement(
      'section',
      { className: 'mtg-render-failure', role: 'alert', 'aria-label': RENDER_FAILED_HEADING },
      createElement('h2', null, RENDER_FAILED_HEADING),
      createElement('pre', { className: 'mtg-render-failure__detail' }, failure.message),
      createElement(
        'button',
        {
          type: 'button',
          className: 'mtg-btn',
          onClick: (): void => {
            this.props.onRetry?.();
            this.setState({ failure: null });
          },
        },
        RENDER_RETRY_LABEL,
      ),
    );
  }
}
