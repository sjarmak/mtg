/**
 * Battle Box / Danger Room Land Station strip and collapsible drawer.
 *
 * Renders the player's outside-the-game land station (5 basics + 5 allied
 * tapped duals) as a compact horizontal row of color-coded mana chips that can
 * be folded into a single pill on tight screens (mobile portrait/landscape and
 * Retroid Pocket 6). Each playable land dispatches through the table's normal
 * `byObject` / `selection` enumeration, so one tap plays the land directly.
 */
import { createElement, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';
import type { Color } from '@mtg/dsl';
import { symbolizeLine } from '../card/SymbolText';
import type { HandCard } from './Hand';

export interface LandStationProps {
  readonly label: string;
  readonly cards: readonly HandCard[];
  /** Total lands this seat started with (typically 10). */
  readonly total?: number;
  /** Compact read-only counter for the opposing seat. */
  readonly compact?: boolean;
  readonly selectedKey?: string;
  readonly onSelect?: (card: HandCard) => void;
  readonly onActivate?: (card: HandCard) => void;
  readonly onMenu?: (card: HandCard) => void;
  readonly pickerFor?: (key: string, name: string) => ReactNode;
  readonly pointed?: ReadonlySet<string>;
}

function landManaSymbols(card: HandCard['card']): string {
  if (card.kind !== 'land') return '';
  return card.producesMana
    .filter((color): color is Color => color !== 'C')
    .map((color) => `{${color}}`)
    .join('');
}

function landEntersTapped(card: HandCard['card']): boolean {
  return card.kind === 'land' && card.entryReplacement?.kind === 'entersTapped';
}

function landShortName(card: HandCard['card']): string {
  if (card.kind === 'land' && card.basicLandType !== undefined) return card.name;
  // Keep allied dual names compact on narrow viewports while full name lives in aria-label / title.
  const first = card.name.split(' ')[0];
  return first !== undefined && first.length >= 4 ? first : card.name;
}

function landColorTag(card: HandCard['card']): string {
  if (card.kind !== 'land') return 'C';
  const colors = card.producesMana.filter((color) => color !== 'C');
  return colors.length === 0 ? 'C' : colors.join('');
}

function landChip(props: LandStationProps, entry: HandCard): ReactElement {
  const ready = entry.playable === true;
  const tapped = landEntersTapped(entry.card);
  const symbols = landManaSymbols(entry.card);
  const colorTag = landColorTag(entry.card);
  const fullLabel = `${ready ? 'Play ' : ''}${entry.card.name}${symbols ? ` (${symbols})` : ''}${tapped ? ', enters tapped' : ''}`;
  const picker = props.pickerFor?.(entry.key, entry.card.name) ?? null;

  return createElement(
    'div',
    {
      key: entry.key,
      className: 'mtg-land-station__item',
      'data-permanent-key': entry.key,
      ...(props.pointed?.has(entry.key) === true ? { 'data-pointed': 'true' } : {}),
    },
    createElement(
      'button',
      {
        type: 'button',
        className: 'mtg-btn mtg-land-station__card',
        disabled: !ready,
        'aria-label': fullLabel,
        title: `${entry.card.name}${tapped ? ' — enters tapped' : ''}`,
        'data-ready': ready ? 'true' : 'false',
        'data-selected': props.selectedKey === entry.key ? 'true' : 'false',
        'data-tapped-entry': tapped ? 'true' : 'false',
        'data-colors': colorTag,
        onClick: (): void => {
          if (!ready) return;
          props.onSelect?.(entry);
        },
        onDoubleClick: (): void => {
          if (!ready || entry.picked === true) return;
          props.onActivate?.(entry);
        },
        onContextMenu: (event: { preventDefault: () => void }): void => {
          if (!ready || props.onMenu === undefined) return;
          event.preventDefault();
          props.onMenu(entry);
        },
      },
      createElement(
        'span',
        { className: 'mtg-land-station__pips', 'aria-hidden': true },
        ...symbolizeLine(symbols),
      ),
      createElement('span', { className: 'mtg-land-station__name' }, landShortName(entry.card)),
      tapped
        ? createElement(
            'span',
            { className: 'mtg-land-station__etb', 'aria-hidden': true, title: 'Enters tapped' },
            '↻',
          )
        : null,
    ),
    picker,
  );
}

export function LandStation(props: LandStationProps): ReactElement {
  const [open, setOpen] = useState(true);
  const count = props.cards.length;
  const total = props.total ?? 10;
  const anyReady = props.cards.some((entry) => entry.playable === true);

  if (props.compact === true) {
    return createElement(
      'div',
      {
        className: 'mtg-land-station mtg-land-station--compact',
        role: 'region',
        'aria-label': `${props.label}, ${String(count)} of ${String(total)} left`,
        'data-seat': 'opponent',
      },
      createElement(
        'span',
        { className: 'mtg-land-station__summary' },
        `Land Station ${String(count)}/${String(total)}`,
      ),
    );
  }

  return createElement(
    'section',
    {
      className: 'mtg-land-station',
      'aria-label': props.label,
      'data-seat': 'you',
      'data-open': open ? 'true' : 'false',
      'data-ready': anyReady ? 'true' : 'false',
      'data-empty': count === 0 ? 'true' : 'false',
    },
    createElement(
      'button',
      {
        type: 'button',
        className: 'mtg-btn mtg-land-station__toggle',
        'aria-expanded': open,
        'aria-label': open
          ? `Collapse ${props.label} (${String(count)} left)`
          : `Open ${props.label} (${String(count)} left)`,
        'data-ready': anyReady ? 'true' : 'false',
        onClick: (): void => setOpen((current) => !current),
      },
      createElement('span', { className: 'mtg-land-station__badge-label' }, 'Lands'),
      createElement('span', { className: 'mtg-land-station__count' }, `${String(count)}/${String(total)}`),
      anyReady
        ? createElement('span', { className: 'mtg-land-station__dot', 'aria-hidden': true }, '●')
        : null,
      createElement(
        'span',
        { className: 'mtg-land-station__chevron', 'aria-hidden': true },
        open ? 'Hide ▴' : 'Show ▾',
      ),
    ),
    open
      ? createElement(
          'div',
          {
            className: 'mtg-land-station__drawer',
            role: 'group',
            'aria-label': `${props.label} cards`,
          },
          count === 0
            ? createElement('span', { className: 'mtg-land-station__empty' }, 'All 10 lands played')
            : props.cards.map((entry) => landChip(props, entry)),
        )
      : null,
  );
}
