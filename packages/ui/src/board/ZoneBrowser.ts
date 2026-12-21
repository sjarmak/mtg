import { createElement, useEffect, useId, useRef, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';
import type { Card as DslCard } from '@mtg/dsl';
import { cardColorIdentity } from '../card/identity';
import { Card, faceAccessibleName, faceDetailText } from '../card/Card';
import { ReadCard } from '../routes/play/full-view';
import type { CardArt } from '../card/ArtSlot';
import { triggerHaptic } from '../haptics';

export interface BrowserCardAction {
  readonly label: string;
  readonly detail?: string | null;
  readonly onChoose: () => void;
}

export interface BrowserCard {
  readonly key: string;
  readonly card: DslCard;
  /** `null` or omitted draws the labeled pending frame, as everywhere else. */
  readonly art?: CardArt | null;
}

export interface ZoneBrowserProps {
  /** The zone's name, spoken: "Wield the Obliterator's graveyard". */
  readonly label: string;
  readonly drawnLabel?: string;
  readonly cards: readonly BrowserCard[];
  readonly emptyText: string;
  readonly seat?: string;
  readonly zone?: string;
  /** Keys of cards in this zone that currently have legal moves (e.g. graveyard abilities). */
  readonly playableKeys?: ReadonlySet<string>;
  /** Legal actions for one card in this zone, rendered on the card when clicked. */
  readonly actionsFor?: (key: string) => readonly BrowserCardAction[];
}

/** `6 cards`, `1 card`. The count a screen reader hears on the toggle. */
function countPhrase(count: number): string {
  return count === 1 ? '1 card' : `${String(count)} cards`;
}

function entry(
  item: BrowserCard,
  selected: boolean,
  playable: boolean,
  onSelect: () => void,
  onClick: () => void,
): ReactElement {
  return createElement(
    'li',
    { key: item.key, className: 'mtg-browser__row' },
    createElement(
      'button',
      {
        type: 'button',
        className: 'mtg-browser__card',
        ...(playable ? { 'data-playable': 'true' } : {}),
        'aria-label': faceAccessibleName(item.card),
        'aria-description': faceDetailText(item.card, item.art),
        'aria-pressed': selected,
        onClick,
        onFocus: onSelect,
      },
      createElement(
        'span',
        { className: 'mtg-browser__face', 'aria-hidden': true },
        createElement(Card, { card: item.card, art: item.art ?? null, size: 'board' }),
      ),
      createElement(
        'span',
        { className: 'mtg-browser__caption' },
        createElement('span', {
          className: 'mtg-swatch',
          'data-identity': cardColorIdentity(item.card),
          'aria-hidden': true,
        }),
        createElement('span', { className: 'mtg-browser__name' }, item.card.name),
        playable
          ? createElement('span', { className: 'mtg-browser__action-dot', 'aria-hidden': true }, '●')
          : null,
      ),
    ),
  );
}

interface ZoneDialog {
  readonly open?: boolean;
  showModal?: () => void;
  close?: () => void;
}

export function ZoneBrowser(props: ZoneBrowserProps): ReactElement {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [actionKey, setActionKey] = useState<string | null>(null);
  const [inspectExpanded, setInspectExpanded] = useState(false);
  const dialog = useRef<ZoneDialog | null>(null);
  useEffect(() => {
    if (open && dialog.current?.open !== true) dialog.current?.showModal?.();
  }, [open]);
  const panelId = useId();
  const count = props.cards.length;
  const newest = props.cards[0];
  const playableKeys = props.playableKeys;
  const hasActions = playableKeys !== undefined && props.cards.some((card) => playableKeys.has(card.key));
  const defaultCard =
    (playableKeys === undefined ? undefined : props.cards.find((card) => playableKeys.has(card.key))) ??
    newest;
  const inspected = props.cards.find((card) => card.key === selected) ?? defaultCard;
  const actionCard = actionKey === null ? undefined : props.cards.find((card) => card.key === actionKey);
  const inspectedPlayable = inspected !== undefined && playableKeys?.has(inspected.key) === true;
  const activeActions =
    actionCard !== undefined && props.actionsFor !== undefined ? props.actionsFor(actionCard.key) : [];
  const close = (): void => {
    dialog.current?.close?.();
    setActionKey(null);
    setInspectExpanded(false);
    setOpen(false);
  };

  const label = createElement('span', { className: 'mtg-zone__label' }, props.drawnLabel ?? props.label);
  const total = createElement('span', { className: 'mtg-zone__count' }, String(count));

  const head: ReactNode =
    count === 0
      ? createElement(
          'div',
          { className: 'mtg-browser__head' },
          label,
          createElement('span', { className: 'mtg-zone__count', 'data-zero': 'true' }, '0'),
          createElement('span', { className: 'mtg-zone__empty' }, props.emptyText),
        )
      : createElement(
          'button',
          {
            type: 'button',
            className: 'mtg-browser__head',
            'aria-expanded': open,
            'aria-controls': panelId,
            'aria-label': hasActions
              ? `${props.label}, ${countPhrase(count)}, actions available`
              : `${props.label}, ${countPhrase(count)}`,
            onClick: () => {
              setSelected(null);
              setActionKey(null);
              setInspectExpanded(false);
              setOpen(!open);
            },
          },
          label,
          total,
          newest === undefined
            ? null
            : createElement('span', { className: 'mtg-browser__newest' }, newest.card.name),
        );

  return createElement(
    'section',
    {
      className: 'mtg-zone mtg-browser',
      'data-tone': 'rail',
      'aria-label': props.label,
      ...(props.seat === undefined ? {} : { 'data-seat': props.seat }),
      ...(props.zone === undefined ? {} : { 'data-zone': props.zone }),
      ...(hasActions ? { 'data-has-actions': 'true' } : {}),
    },
    head,
    open && count > 0
      ? createElement(
          'dialog',
          {
            className: 'mtg-zone-dialog',
            'aria-label': props.label,
            id: panelId,
            ref: (node: unknown): void => {
              dialog.current = node as ZoneDialog | null;
            },
            onKeyDown: (event: {
              readonly key?: string;
              preventDefault?: () => void;
              stopPropagation?: () => void;
            }): void => {
              if (event.key !== 'Escape') return;
              // Never let Escape inside a zone browser escape to PlayView and clear an active cast/target choice.
              event.stopPropagation?.();
              if (actionKey !== null) {
                event.preventDefault?.();
                setActionKey(null);
                return;
              }
              if (inspectExpanded) {
                event.preventDefault?.();
                setInspectExpanded(false);
                return;
              }
              close();
            },
            onCancel: (event: { preventDefault: () => void }): void => {
              if (actionKey !== null) {
                event.preventDefault();
                setActionKey(null);
                return;
              }
              if (inspectExpanded) {
                event.preventDefault();
                setInspectExpanded(false);
                return;
              }
              setOpen(false);
            },
          },
          createElement(
            'div',
            { className: 'mtg-zone-dialog__head' },
            createElement('span', null, props.label, ` (${String(count)})`),
            createElement(
              'div',
              { className: 'mtg-zone-dialog__head-actions' },
              inspectExpanded
                ? createElement(
                    'button',
                    {
                      type: 'button',
                      className: 'mtg-btn',
                      onClick: (): void => setInspectExpanded(false),
                    },
                    'All cards',
                  )
                : null,
              createElement('button', { type: 'button', className: 'mtg-btn', onClick: close }, 'Close'),
            ),
          ),
          createElement(
            'div',
            {
              className: 'mtg-zone-dialog__body',
              ...(inspectExpanded ? { 'data-inspect': 'true' } : {}),
            },
            createElement(
              'ul',
              { className: 'mtg-browser__list' },
              ...props.cards.map((item) => {
                const playable = playableKeys?.has(item.key) === true;
                return entry(
                  item,
                  item.key === inspected?.key,
                  playable,
                  () => setSelected(item.key),
                  () => {
                    triggerHaptic('selection');
                    setSelected(item.key);
                    if (playable) {
                      setActionKey(item.key);
                    } else {
                      setActionKey(null);
                      setInspectExpanded(true);
                    }
                  },
                );
              }),
            ),
            inspected === undefined
              ? null
              : createElement(
                  'div',
                  {
                    className: 'mtg-zone-dialog__preview',
                    ...(inspectedPlayable ? { 'data-playable': 'true' } : {}),
                  },
                  createElement(ReadCard, {
                    key: inspected.key,
                    inspected: { key: inspected.key, card: inspected.card, art: inspected.art ?? null },
                    ...(inspectedPlayable
                      ? {
                          onSelect: (): void => {
                            setActionKey((current) => (current === inspected.key ? null : inspected.key));
                          },
                        }
                      : {}),
                  }),
                ),
            actionCard !== undefined && activeActions.length > 0
              ? createElement(
                  'div',
                  {
                    className: 'mtg-zone-dialog__card-modal',
                    role: 'group',
                    'aria-label': `Actions for ${actionCard.card.name}`,
                  },
                  createElement('span', { className: 'mtg-picker__title' }, actionCard.card.name),
                  createElement(
                    'div',
                    { className: 'mtg-picker__list' },
                    ...activeActions.map((action, idx) =>
                      createElement(
                        'button',
                        {
                          key: `${String(idx)}:${action.label}`,
                          type: 'button',
                          className: 'mtg-btn',
                          ...(idx === 0 ? { 'data-variant': 'primary', autoFocus: true } : {}),
                          onClick: (): void => {
                            triggerHaptic('medium');
                            close();
                            action.onChoose();
                          },
                        },
                        action.detail ? `${action.label} — ${action.detail}` : action.label,
                      ),
                    ),
                  ),
                  createElement(
                    'div',
                    { className: 'mtg-zone-dialog__modal-footer' },
                    createElement(
                      'button',
                      {
                        type: 'button',
                        className: 'mtg-btn',
                        onClick: (): void => {
                          setSelected(actionCard.key);
                          setInspectExpanded(true);
                          setActionKey(null);
                        },
                      },
                      'Inspect',
                    ),
                    createElement(
                      'button',
                      {
                        type: 'button',
                        className: 'mtg-btn',
                        onClick: (): void => setActionKey(null),
                      },
                      'Cancel',
                    ),
                  ),
                )
              : null,
          ),
        )
      : null,
  );
}
