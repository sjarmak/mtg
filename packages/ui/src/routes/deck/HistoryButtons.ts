/**
 * Undo and Redo on a builder's bar, and the keys that press them.
 *
 * `issue 328`. `./edit-history.ts` holds the history; this draws the two
 * controls every builder shares, so the Constructed builder, both Limited
 * builders and an opened deck all say the same words and take the same keys.
 *
 * The visible label is one word, because the bar wraps on a phone and each
 * extra word is width it takes from the rest of the row. What the press will
 * reverse is in the accessible name and the tooltip (`Undo +1 Lightning
 * Lash`), which is where a person checking before they press looks for it.
 */
import { Fragment, createElement } from 'react';
import type { ReactElement } from 'react';
import { redoName, undoName, useHistoryKeys } from './edit-history';
import type { EditHistoryControls } from './edit-history';

export const UNDO_LABEL = 'Undo';
export const REDO_LABEL = 'Redo';

export function HistoryButtons(props: { readonly controls: EditHistoryControls }): ReactElement {
  const { controls } = props;
  useHistoryKeys(controls);
  const button = (label: string, name: string, press: (() => void) | null): ReactElement =>
    createElement(
      'button',
      {
        key: label,
        type: 'button',
        className: 'mtg-btn',
        'data-history': label.toLowerCase(),
        'aria-label': name,
        title: name,
        disabled: press === null,
        onClick: press ?? undefined,
      },
      label,
    );
  return createElement(
    Fragment,
    null,
    button(UNDO_LABEL, undoName(controls), controls.undo),
    button(REDO_LABEL, redoName(controls), controls.redo),
  );
}
