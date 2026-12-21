import { createElement as h, useId, useMemo, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { useDismissable } from '../routes/play/dismiss.js';
import type { ContainerNode } from '../routes/play/focus.js';

export type FormatGroup = 'Custom' | 'DSL' | 'Forge' | 'Official';

export interface FormatOption {
  readonly value: string;
  readonly label: string;
  readonly group: FormatGroup;
  readonly disabled?: boolean;
}

const GROUP_ORDER: readonly FormatGroup[] = ['Custom', 'DSL', 'Forge', 'Official'];

interface FormatSelectProps {
  readonly label: string;
  readonly selectClassName?: string;
  readonly options: readonly FormatOption[];
  readonly selected: string | null;
  readonly onSelect: (value: string) => void;
}

/** Suggestions are explicit choices; editing or dismissing never changes the format. */
export function FormatSelect(props: FormatSelectProps): ReactElement {
  const [query, setQuery] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState<string | null>(null);
  const rootRef = useRef<ContainerNode | null>(null);
  const input = useRef<{ focus(): void; blur?(): void } | null>(null);
  const skipBlurRef = useRef(false);
  const interactingInsideRef = useRef(false);
  const interactTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const markInteracting = (): void => {
    if (interactTimerRef.current !== null) {
      clearTimeout(interactTimerRef.current);
      interactTimerRef.current = null;
    }
    interactingInsideRef.current = true;
  };
  const releaseInteracting = (): void => {
    if (interactTimerRef.current !== null) clearTimeout(interactTimerRef.current);
    interactTimerRef.current = setTimeout(() => {
      interactingInsideRef.current = false;
      interactTimerRef.current = null;
    }, 150);
  };
  const id = useId();
  const search = (query ?? '').trim().toLocaleLowerCase();
  const groupedAll = useMemo(
    () =>
      GROUP_ORDER.map((group) => ({
        group,
        rows: props.options.filter((option) => option.group === group),
      })).filter((entry) => entry.rows.length > 0),
    [props.options],
  );
  const groupedShown = useMemo(
    () =>
      search === ''
        ? groupedAll
        : groupedAll
            .map((entry) => ({
              group: entry.group,
              rows: entry.rows.filter((option) => option.label.toLocaleLowerCase().includes(search)),
            }))
            .filter((entry) => entry.rows.length > 0),
    [groupedAll, search],
  );
  const shown = useMemo(() => groupedShown.flatMap((entry) => entry.rows), [groupedShown]);
  const optionIndexByValue = useMemo(() => {
    const map = new Map<string, number>();
    props.options.forEach((option, index) => {
      if (!map.has(option.value)) map.set(option.value, index);
    });
    return map;
  }, [props.options]);
  const selected = props.options.find((option) => option.value === props.selected);
  const selectionShown = shown.some((option) => option.value === props.selected);
  const enabled = useMemo(() => shown.filter((option) => option.disabled !== true), [shown]);
  const highlighted = open ? enabled.find((option) => option.value === active) : undefined;
  const optionId = (value: string): string => `${id}-${String(optionIndexByValue.get(value) ?? -1)}`;
  const dismiss = (): void => {
    if (interactTimerRef.current !== null) {
      clearTimeout(interactTimerRef.current);
      interactTimerRef.current = null;
    }
    interactingInsideRef.current = false;
    setOpen(false);
    setQuery(null);
    setActive(null);
  };
  const choose = (value: string): void => {
    const option = props.options.find((row) => row.value === value);
    if (option === undefined || option.disabled === true) return;
    dismiss();
    props.onSelect(value);
  };
  const reveal = (): void => {
    setOpen(true);
    if (query === null) setQuery('');
  };
  const openFromTrigger = (): void => {
    if (props.options.length === 0) return;
    setOpen((was) => {
      if (was) {
        setQuery(null);
        setActive(null);
        return false;
      }
      // Blurring without refocusing avoids WKWebView zoom and iOS keyboard popups when opening via ▾.
      skipBlurRef.current = true;
      input.current?.blur?.();
      skipBlurRef.current = false;
      setQuery(null);
      setActive(null);
      return true;
    });
  };
  useDismissable({
    open,
    within: () => rootRef.current,
    outside: true,
    onDismiss: dismiss,
  });
  const keyDown = (event: {
    key: string;
    nativeEvent: { isComposing?: boolean };
    preventDefault(): void;
    stopPropagation(): void;
  }): void => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      dismiss();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      reveal();
      const index = enabled.findIndex((option) => option.value === highlighted?.value);
      const next =
        index < 0
          ? event.key === 'ArrowDown'
            ? 0
            : enabled.length - 1
          : (index + (event.key === 'ArrowDown' ? 1 : -1) + enabled.length) % enabled.length;
      setActive(enabled[next]?.value ?? null);
    } else if (event.key === 'Enter' && open) {
      event.preventDefault();
      if (highlighted !== undefined) choose(highlighted.value);
    }
  };
  return h(
    'div',
    {
      className: 'mtg-format-select',
      ref: (node: unknown) => {
        rootRef.current = node as ContainerNode | null;
      },
      onBlur: (event: { currentTarget: { contains(node: unknown): boolean }; relatedTarget: unknown }) => {
        if (skipBlurRef.current || interactingInsideRef.current) return;
        if (!event.currentTarget.contains(event.relatedTarget)) dismiss();
      },
    },
    h('input', {
      className: 'mtg-input',
      type: 'text',
      role: 'combobox',
      'aria-label': 'Search formats',
      'aria-expanded': open,
      'aria-autocomplete': 'list',
      'aria-controls': open ? id : undefined,
      'aria-activedescendant': highlighted === undefined ? undefined : optionId(highlighted.value),
      'aria-describedby': `${id}-status`,
      autoComplete: 'off',
      placeholder: 'Search formats',
      value: query ?? selected?.label ?? '',
      ref: (node: unknown) => {
        input.current = node as { focus(): void; blur?(): void } | null;
      },
      onFocus: reveal,
      onClick: reveal,
      onKeyDown: keyDown,
      onChange: (event: { target: { value: string } }) => {
        setQuery(event.target.value);
        setOpen(true);
        setActive(null);
      },
    }),
    h(
      'button',
      {
        type: 'button',
        className: 'mtg-btn mtg-format-select__clear',
        'aria-label': 'Clear format search',
        style: { visibility: query ? 'visible' : 'hidden' },
        onPointerDown: (event: { preventDefault(): void }) => event.preventDefault(),
        onClick: () => {
          input.current?.focus();
          setQuery('');
          setActive(null);
          setOpen(true);
        },
      },
      '×',
    ),
    h(
      'span',
      { className: 'mtg-format-select__trigger' },
      h(
        'select',
        {
          className: `mtg-select mtg-format-select__native ${props.selectClassName ?? ''}`,
          'aria-label': props.label,
          title: 'Open format list',
          onMouseDown: (event: { preventDefault(): void }) => {
            if (props.options.length === 0) return;
            event.preventDefault();
            openFromTrigger();
          },
          onFocus: dismiss,
          value: selectionShown ? props.selected : '',
          disabled: shown.length === 0,
          onChange: (event: { target: { value: string } }) => choose(event.target.value),
        },
        selectionShown
          ? null
          : h(
              'option',
              { value: '', disabled: true },
              shown.length === 0 ? 'No matching formats' : 'Choose a format',
            ),
        ...groupedShown.map(({ group, rows }) =>
          h(
            'optgroup',
            { key: group, label: group },
            ...rows.map((option) =>
              h(
                'option',
                {
                  key: option.value,
                  value: option.value,
                  disabled: option.disabled,
                  'aria-disabled': option.disabled === true ? true : undefined,
                },
                option.label,
              ),
            ),
          ),
        ),
      ),
      props.options.length === 0
        ? null
        : h('span', {
            className: 'mtg-sheet-select__hit',
            'aria-hidden': true,
            onPointerDown: (event: { preventDefault(): void }) => {
              event.preventDefault();
            },
            onClick: (event: { preventDefault(): void; stopPropagation(): void }) => {
              event.preventDefault();
              event.stopPropagation();
              openFromTrigger();
            },
          }),
    ),
    h(
      'span',
      { id: `${id}-status`, className: 'mtg-sr-only', role: 'status' },
      `${open ? `${String(shown.length)} matching formats · ` : ''}Selected: ${selected?.label ?? 'none'}`,
    ),
    !open
      ? null
      : h(
          'div',
          {
            className: 'mtg-format-select__backdrop',
            onClick: (event: { target: unknown; currentTarget: unknown }) => {
              if (event.target === event.currentTarget) dismiss();
            },
          },
          h(
            'div',
            {
              className: 'mtg-format-select__sheet',
              onPointerDown: markInteracting,
              onMouseDown: markInteracting,
              onPointerUp: releaseInteracting,
              onPointerCancel: releaseInteracting,
              onClick: releaseInteracting,
            },
            h(
              'div',
              { className: 'mtg-format-select__sheet-head' },
              h(
                'div',
                { className: 'mtg-format-select__sheet-title' },
                h('strong', null, props.label),
                h('span', { className: 'mtg-format-select__sheet-count' }, `${String(shown.length)} formats`),
              ),
              h(
                'button',
                {
                  type: 'button',
                  className: 'mtg-btn',
                  onPointerDown: (event: { preventDefault(): void }) => event.preventDefault(),
                  onClick: dismiss,
                },
                'Done',
              ),
            ),
            h(
              'div',
              { className: 'mtg-format-select__sheet-search-wrap' },
              h('input', {
                type: 'search',
                className: 'mtg-input mtg-format-select__sheet-search',
                'aria-label': 'Filter formats',
                placeholder: 'Filter formats...',
                autoComplete: 'off',
                value: query ?? '',
                onKeyDown: keyDown,
                onChange: (event: { target: { value: string } }) => {
                  setQuery(event.target.value);
                  setActive(null);
                },
              }),
              query
                ? h(
                    'button',
                    {
                      type: 'button',
                      className: 'mtg-btn',
                      'aria-label': 'Clear filter',
                      onPointerDown: (event: { preventDefault(): void }) => event.preventDefault(),
                      onClick: () => {
                        setQuery('');
                        setActive(null);
                      },
                    },
                    'Clear',
                  )
                : null,
            ),
            h(
              'div',
              { id, role: 'listbox', 'aria-label': 'Matching formats', className: 'mtg-format-select__list' },
              shown.length === 0
                ? h('div', { className: 'mtg-format-select__empty' }, 'No matching formats')
                : null,
              ...groupedShown.map(({ group, rows }) =>
                h(
                  'div',
                  { key: group, role: 'group', 'aria-label': group },
                  h('div', { className: 'mtg-format-select__group', 'aria-hidden': true }, group),
                  ...rows.map((option) =>
                    h(
                      'div',
                      {
                        key: option.value,
                        id: optionId(option.value),
                        role: 'option',
                        'aria-selected': option.value === props.selected,
                        'aria-disabled': option.disabled === true ? true : undefined,
                        'data-active': highlighted?.value === option.value ? 'true' : undefined,
                        className: 'mtg-format-select__option',
                        tabIndex: -1,
                        ref: (node: unknown) => {
                          if (highlighted?.value === option.value)
                            (
                              node as { scrollIntoView?(options: { block: string }): void } | null
                            )?.scrollIntoView?.({ block: 'nearest' });
                        },
                        onMouseDown: (event: { preventDefault(): void }) => event.preventDefault(),
                        onPointerDown: (event: { preventDefault(): void }) => event.preventDefault(),
                        onClick: () => choose(option.value),
                      },
                      option.label,
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
  );
}
