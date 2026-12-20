import { createElement as h, useId, useRef, useState } from 'react';
import type { ReactElement } from 'react';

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
  const input = useRef<{ focus(): void } | null>(null);
  const id = useId();
  const search = (query ?? '').trim().toLocaleLowerCase();
  const shown = GROUP_ORDER.flatMap((group) =>
    props.options.filter(
      (option) => option.group === group && option.label.toLocaleLowerCase().includes(search),
    ),
  );
  const selected = props.options.find((option) => option.value === props.selected);
  const selectionShown = shown.some((option) => option.value === props.selected);
  const enabled = shown.filter((option) => option.disabled !== true);
  const highlighted = open ? enabled.find((option) => option.value === active) : undefined;
  const optionId = (value: string): string =>
    `${id}-${String(props.options.findIndex((option) => option.value === value))}`;
  const dismiss = (): void => {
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
      onBlur: (event: { currentTarget: { contains(node: unknown): boolean }; relatedTarget: unknown }) => {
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
        input.current = node as { focus(): void } | null;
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
            if (shown.length === 0) return;
            event.preventDefault();
            input.current?.focus();
            setOpen((was) => !was);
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
        ...GROUP_ORDER.flatMap((group) => {
          const rows = shown.filter((option) => option.group === group);
          return rows.length === 0
            ? []
            : [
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
              ];
        }),
      ),
      shown.length === 0
        ? null
        : h('span', {
            className: 'mtg-sheet-select__hit',
            'aria-hidden': true,
            onPointerDown: (event: { pointerType?: string; preventDefault(): void }) => {
              if (event.pointerType === 'mouse') event.preventDefault();
            },
            onClick: (event: { preventDefault(): void; stopPropagation(): void }) => {
              event.preventDefault();
              event.stopPropagation();
              if (open) {
                dismiss();
              } else {
                input.current?.focus();
                reveal();
              }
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
          { id, role: 'listbox', 'aria-label': 'Matching formats', className: 'mtg-format-select__list' },
          shown.length === 0
            ? h('div', { className: 'mtg-format-select__empty' }, 'No matching formats')
            : null,
          ...GROUP_ORDER.flatMap((group) => {
            const rows = shown.filter((option) => option.group === group);
            return rows.length === 0
              ? []
              : [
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
                          ref: (node: unknown) => {
                            if (highlighted?.value === option.value)
                              (
                                node as { scrollIntoView?(options: { block: string }): void } | null
                              )?.scrollIntoView?.({ block: 'nearest' });
                          },
                          onPointerDown: (event: { preventDefault(): void }) => event.preventDefault(),
                          onClick: () => choose(option.value),
                        },
                        option.label,
                      ),
                    ),
                  ),
                ];
          }),
        ),
  );
}
