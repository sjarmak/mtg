/**
 * The hand's own collapse (space economy #4, shared by phone and desktop).
 *
 * Not the hand seam (`./hand-seam.ts`), which resizes the split and keeps the
 * hand drawn: this folds the held cards away entirely, so the battlefield takes
 * the lane's height. Remembered per browser, like the side panel, and open by
 * default on every layout, because a hand nobody asked to hide must be visible.
 * The toggle is drawn in the seam beside the divider, where the hand's edge is.
 */
import { createElement } from 'react';
import type { ReactElement } from 'react';
import { useStoredCollapse } from './collapse-preference';
import type { CollapsePreference } from './collapse-preference';

export const HAND_TOGGLE_LABEL = 'Hand';

const STORE_KEY = 'mtg.play.hand';

export function useHandCollapse(): CollapsePreference {
  return useStoredCollapse(STORE_KEY, false);
}

/** The toggle, with the held count in its name so a folded hand still says how many. */
export function handToggle(
  state: Pick<CollapsePreference, 'collapsed' | 'toggle'>,
  held: number,
): ReactElement {
  return createElement(
    'button',
    {
      type: 'button',
      className: 'mtg-btn mtg-hand-toggle',
      'aria-expanded': !state.collapsed,
      'aria-label': `${HAND_TOGGLE_LABEL}, ${String(held)} ${held === 1 ? 'card' : 'cards'}`,
      onClick: state.toggle,
    },
    createElement('span', { 'aria-hidden': true }, state.collapsed ? '▴' : '▾'),
    createElement('span', { 'aria-hidden': true }, ` ${HAND_TOGGLE_LABEL} ${String(held)}`),
  );
}
