import { createElement, useEffect, useId, useRef, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { crampedTable, watchCrampedTable } from '../play/collapse-preference';

export function useBuilderControlsDisclosure(): boolean {
  const query = '(max-width: 75rem)';
  const [compact, setCompact] = useState(() => crampedTable(query));
  useEffect(() => watchCrampedTable(query, setCompact), [query]);
  return compact;
}

interface DeckInspectorProps {
  readonly name: string | null;
  readonly children?: ReactNode;
}

export function DeckInspector(props: DeckInspectorProps): ReactElement {
  const [open, setOpen] = useState(false);
  const toggle = useRef<{ focus: () => void } | null>(null);
  const id = useId();
  return createElement(
    'aside',
    {
      className: 'mtg-builder-inspector',
      'aria-label': 'Card inspector',
      'data-open': String(open),
      onKeyDown: (event: { readonly key: string }): void => {
        if (event.key !== 'Escape' || !open) return;
        setOpen(false);
        toggle.current?.focus();
      },
    },
    createElement(
      'div',
      { className: 'mtg-builder-inspector__head' },
      createElement('strong', null, props.name ?? 'Card inspector'),
      createElement(
        'button',
        {
          type: 'button',
          className: 'mtg-btn mtg-builder-inspector__toggle',
          ref: (element: unknown): void => {
            toggle.current = element as { focus: () => void } | null;
          },
          'aria-expanded': open,
          'aria-controls': id,
          disabled: props.name === null && !open,
          onClick: () => setOpen(!open),
        },
        open ? 'Close inspector' : 'Inspect',
      ),
    ),
    createElement(
      'div',
      { id, className: 'mtg-builder-inspector__body' },
      props.name === null
        ? createElement('p', { className: 'mtg-deck__pane-note' }, 'Select a card to inspect it.')
        : props.children,
    ),
  );
}
