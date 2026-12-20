/**
 * Dark-themed in-app bottom-sheet / popover option selector.
 *
 * Replaces harsh light-gray native `<select>` popups on iOS / WKWebView /
 * mobile webviews with a Taproom warm-obsidian & gold listbox while retaining
 * the semantic `<select>` element in the DOM for screen-reader combobox
 * semantics, form state, and direct `change` dispatch.
 *
 * Pointer taps are intercepted by a non-focusable overlay (`__hit`) so mobile
 * browsers never open the OS wheel/sheet; keyboard users open the same listbox
 * with Enter, Space, ArrowDown, or ArrowUp and navigate with Arrow keys,
 * Home/End, Enter/Space, and Escape. Dismissing restores focus to the trigger
 * without disturbing scroll position.
 */
import { createElement as h, useCallback, useId, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { triggerHaptic } from '../haptics';
import { useDismissable } from '../routes/play/dismiss';
import type { ContainerNode } from '../routes/play/focus';

export interface SheetSelectOption {
  readonly value: string;
  readonly label: string;
  readonly disabled?: boolean;
  readonly detail?: string;
}

export interface OptionSheetSelectProps {
  readonly label: string;
  readonly title?: string;
  readonly className?: string;
  readonly value: string;
  readonly placeholder?: string;
  readonly disabled?: boolean;
  readonly ariaDescription?: string;
  readonly options: readonly SheetSelectOption[];
  readonly onChange: (value: string) => void;
}

interface FocusableSelect {
  focus(options?: { readonly preventScroll?: boolean }): void;
}

interface ScrollableOption {
  scrollIntoView?(options: { readonly block: string }): void;
}

export function OptionSheetSelect(props: OptionSheetSelectProps): ReactElement {
  const { label, value, options, disabled = false, onChange } = props;
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState<string | null>(null);
  const rootRef = useRef<ContainerNode | null>(null);
  const selectRef = useRef<FocusableSelect | null>(null);
  const listId = useId();

  const enabled = options.filter((option) => option.disabled !== true);
  const highlighted = open
    ? (enabled.find((option) => option.value === active) ??
      enabled.find((option) => option.value === value) ??
      enabled[0])
    : undefined;

  const optionId = (optionValue: string): string =>
    `${listId}-${String(options.findIndex((option) => option.value === optionValue))}`;

  const restoreFocus = useCallback((): void => {
    selectRef.current?.focus({ preventScroll: true });
  }, []);

  const dismiss = useCallback((): void => {
    setOpen(false);
    setActive(null);
    restoreFocus();
  }, [restoreFocus]);

  const openSheet = useCallback((): void => {
    if (disabled || enabled.length === 0) return;
    triggerHaptic('selection');
    const initial = enabled.find((option) => option.value === value)?.value ?? enabled[0]?.value ?? null;
    setActive(initial);
    setOpen(true);
  }, [disabled, enabled, value]);

  const toggleSheet = useCallback((): void => {
    if (open) dismiss();
    else openSheet();
  }, [dismiss, open, openSheet]);

  const choose = useCallback(
    (nextValue: string): void => {
      const option = options.find((row) => row.value === nextValue);
      if (option === undefined || option.disabled === true) return;
      triggerHaptic('selection');
      setOpen(false);
      setActive(null);
      if (nextValue !== value) onChange(nextValue);
      restoreFocus();
    },
    [onChange, options, restoreFocus, value],
  );

  useDismissable({
    open,
    within: () => rootRef.current,
    outside: true,
    onDismiss: dismiss,
  });

  const moveHighlight = (step: 1 | -1 | 'first' | 'last'): void => {
    if (enabled.length === 0) return;
    if (step === 'first') {
      setActive(enabled[0]?.value ?? null);
      return;
    }
    if (step === 'last') {
      setActive(enabled[enabled.length - 1]?.value ?? null);
      return;
    }
    const index = enabled.findIndex((option) => option.value === highlighted?.value);
    const next =
      index < 0 ? (step === 1 ? 0 : enabled.length - 1) : (index + step + enabled.length) % enabled.length;
    setActive(enabled[next]?.value ?? null);
  };

  const handleKeyDown = (event: { key: string; preventDefault(): void; stopPropagation(): void }): void => {
    if (disabled) return;
    if (!open) {
      if (
        event.key === 'Enter' ||
        event.key === ' ' ||
        event.key === 'ArrowDown' ||
        event.key === 'ArrowUp'
      ) {
        event.preventDefault();
        openSheet();
      }
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      dismiss();
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      moveHighlight(1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      moveHighlight(-1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      moveHighlight('first');
    } else if (event.key === 'End') {
      event.preventDefault();
      moveHighlight('last');
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (highlighted !== undefined) choose(highlighted.value);
    }
  };

  const selectClass = props.className === undefined ? 'mtg-select' : `mtg-select ${props.className}`;

  return h(
    'span',
    {
      ref: (node: unknown) => {
        rootRef.current = node as ContainerNode | null;
      },
      className: 'mtg-sheet-select',
      'data-open': open ? 'true' : undefined,
      'data-disabled': disabled ? 'true' : undefined,
    },
    h(
      'select',
      {
        ref: (node: unknown) => {
          selectRef.current = node as FocusableSelect | null;
        },
        className: selectClass,
        value,
        disabled,
        'aria-label': label,
        ...(props.ariaDescription === undefined ? {} : { 'aria-description': props.ariaDescription }),
        'aria-expanded': open,
        'aria-controls': open ? listId : undefined,
        'aria-activedescendant': highlighted === undefined ? undefined : optionId(highlighted.value),
        onMouseDown: (event: { preventDefault(): void }) => {
          if (disabled) return;
          event.preventDefault();
          selectRef.current?.focus({ preventScroll: true });
        },
        onClick: (event: { preventDefault(): void }) => {
          if (disabled) return;
          event.preventDefault();
          toggleSheet();
        },
        onKeyDown: handleKeyDown,
        onChange: (event: { target: { value: string } }) => {
          const next = event.target.value;
          const option = options.find((row) => row.value === next);
          if (option === undefined || option.disabled === true) return;
          onChange(next);
        },
      },
      props.placeholder === undefined ? null : h('option', { value: '', disabled: true }, props.placeholder),
      ...options.map((option) =>
        h(
          'option',
          {
            key: option.value,
            value: option.value,
            disabled: option.disabled === true && option.value !== value,
          },
          option.label,
        ),
      ),
    ),
    disabled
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
            selectRef.current?.focus({ preventScroll: true });
            toggleSheet();
          },
        }),
    !open
      ? null
      : h(
          'div',
          {
            className: 'mtg-sheet-select__backdrop',
            role: 'presentation',
            onClick: (event: {
              target: unknown;
              currentTarget: unknown;
              preventDefault(): void;
              stopPropagation(): void;
            }) => {
              event.preventDefault();
              event.stopPropagation();
              if (event.target === event.currentTarget) {
                dismiss();
              }
            },
          },
          h(
            'div',
            {
              className: 'mtg-sheet-select__sheet',
              role: 'dialog',
              'aria-modal': 'true',
              'aria-label': props.title ?? label,
              onKeyDown: handleKeyDown,
            },
            h(
              'div',
              { className: 'mtg-sheet-select__head' },
              h('span', { className: 'mtg-sheet-select__title' }, props.title ?? label),
              h(
                'button',
                {
                  type: 'button',
                  className: 'mtg-btn mtg-sheet-select__close',
                  'aria-label': `Close ${label}`,
                  onClick: (event: { preventDefault(): void; stopPropagation(): void }) => {
                    event.preventDefault();
                    event.stopPropagation();
                    dismiss();
                  },
                },
                'Done',
              ),
            ),
            h(
              'div',
              {
                id: listId,
                role: 'listbox',
                'aria-label': label,
                className: 'mtg-sheet-select__list',
              },
              ...options.map((option) => {
                const selected = option.value === value;
                const isActive = highlighted?.value === option.value;
                return h(
                  'div',
                  {
                    key: option.value,
                    id: optionId(option.value),
                    role: 'option',
                    'aria-selected': selected,
                    'aria-disabled': option.disabled === true ? true : undefined,
                    'data-active': isActive ? 'true' : undefined,
                    className: 'mtg-sheet-select__option',
                    ref: (node: unknown) => {
                      if (isActive) {
                        (node as ScrollableOption | null)?.scrollIntoView?.({ block: 'nearest' });
                      }
                    },
                    onPointerDown: (event: { preventDefault(): void }) => event.preventDefault(),
                    onClick: (event: { preventDefault(): void; stopPropagation(): void }) => {
                      event.preventDefault();
                      event.stopPropagation();
                      choose(option.value);
                    },
                  },
                  h('span', { className: 'mtg-sheet-select__option-label' }, option.label),
                  option.detail === undefined
                    ? null
                    : h('span', { className: 'mtg-sheet-select__option-detail' }, option.detail),
                );
              }),
            ),
          ),
        ),
  );
}
