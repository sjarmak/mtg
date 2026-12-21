import { createElement } from 'react';
import type { ReactElement } from 'react';
import type { PaneControls } from '../deck/DeckPane';
import { groupingLabel } from '../deck/grouping';

interface LimitedPaneControlsProps {
  readonly pane: string;
  readonly controls: PaneControls;
}

export function LimitedPaneControls(props: LimitedPaneControlsProps): ReactElement {
  const { pane, controls } = props;
  return createElement(
    'div',
    { className: 'mtg-limited__organize' },
    createElement(
      'div',
      { className: 'mtg-toolbar', role: 'group', 'aria-label': `${pane}, View` },
      ...(['compact', 'full'] as const).map((mode) =>
        createElement(
          'button',
          {
            key: mode,
            type: 'button',
            className: 'mtg-btn',
            'aria-pressed': controls.view.mode === mode,
            onClick: (): void => controls.view.setMode(mode),
          },
          mode === 'full' ? 'Separate cards' : 'Stacked columns',
        ),
      ),
    ),
    createElement(
      'div',
      { className: 'mtg-toolbar', role: 'group', 'aria-label': `${pane}, Group by` },
      ...controls.offered.map((grouping) =>
        createElement(
          'button',
          {
            key: grouping,
            type: 'button',
            className: 'mtg-btn',
            'aria-pressed': controls.grouping.grouping === grouping,
            onClick: (): void => controls.grouping.setGrouping(grouping),
          },
          groupingLabel(grouping),
        ),
      ),
    ),
  );
}
