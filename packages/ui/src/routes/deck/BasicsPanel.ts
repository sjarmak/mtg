/**
 * The mana base as five counts a person can move.
 *
 * All five colors are always shown, including the ones at zero: a splash starts
 * as a basic that is not there yet, and a panel that hid the empty colors would
 * be a panel that could not add one. The note says which base is on screen,
 * because "17 lands" reads the same whether it was apportioned or counted out
 * and only one of those is undoable.
 *
 * Shared by the sealed builder and the Constructed one. It was the sealed
 * screen's private function until Constructed needed the identical control, and
 * the two would have had to keep the same five labels right in two files —
 * which is the same reason `BASIC_FOR_COLOR` below is read off the DSL's
 * vocabulary rather than listed again.
 *
 * # One row, not a panel
 *
 * The playtester's UI pass: "replace the large mana base panel with a compact
 * control: `Lands 24  W 5 U 5 B 5 R 5 G 4`". A bordered box with a title, a
 * note and a sentence of explanation was three lines of chrome around five
 * numbers, on a screen whose subject is the cards beside it. What survives is
 * the five counts, their two buttons each, and a compact suggested state;
 * the shared mana glyph carries the color at a glance and
 * its accessible label names the basic land outright.
 *
 * Distinct from `./ManaBasePanel`, which reports a finished artifact's mana base
 * and edits nothing.
 */
import { createElement, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ReactElement } from 'react';
import type { BasicLandType, Color } from '@mtg/dsl';
import { BASIC_LAND_COLOR, BASIC_LAND_TYPES, COLORS } from '@mtg/dsl';
import { symbolElement } from '../../card/SymbolText';
import { DEFAULT_SYMBOL_SET } from '../../card/symbols';
import type { SymbolSet } from '../../card/symbols';
import { useDismissable } from '../play/dismiss';
import type { ContainerNode } from '../play/focus';
import { withArticle } from './article';

export const MANA_BASE_LABEL = 'Mana base';

/** The mana base's own suggest affordance, the twin of "Suggest a build". */
export const SUGGEST_BASICS_LABEL = 'Suggest a mana base';

/**
 * The caption beside the counts, which is also why Suggest is or is not live.
 *
 * `mtg-0j5aw4`. The caption used to be the single word `suggested`, next to a
 * Suggest button that was disabled with nothing saying why: a control that
 * refuses a press owes the reason, and here the reason is that the counts on
 * screen already are the suggestion, so there is nothing for it to restore.
 * The disabled button names this caption as its accessible description, so a
 * screen reader hears the same reason a sighted reader sees.
 */
export const BASICS_CAPTION = { suggested: 'Suggested' } as const;

/** Accessible names for the per-color controls, so a test can click one by name. */
export function addBasicLabel(type: BasicLandType): string {
  return `Add ${withArticle(type)}`;
}

export function cutBasicLabel(type: BasicLandType): string {
  return `Cut ${withArticle(type)}`;
}

const BASIC_FOR_COLOR: Readonly<Record<Color, BasicLandType>> = Object.fromEntries(
  BASIC_LAND_TYPES.map((type) => [BASIC_LAND_COLOR[type], type]),
) as Record<Color, BasicLandType>;

export interface BasicsLandSummary {
  readonly id?: string;
  readonly name?: string;
  readonly basicLandType?: unknown;
}

export interface BasicsPanelProps {
  readonly deck: {
    readonly lands: readonly (BasicsLandSummary | undefined)[] | { readonly length: number };
    readonly manaBase: { readonly landsByColor: Readonly<Record<Color, number>> };
  };
  /** True when the counts on screen are the person's rather than the suggestion. */
  readonly chosen: boolean;
  /** Adds (+1) or cuts (-1) one basic of a color. */
  readonly onAdjustBasics: (color: Color, delta: number) => void;
  /** Hands the deck back to the mana base the picks apportion. */
  readonly onSuggestBasics: () => void;
  /** The same staged/offline symbol selection used by card faces. */
  readonly symbols?: SymbolSet;
  readonly collapsible?: boolean;
}

function basicControl(
  color: Color,
  count: number,
  onAdjust: (color: Color, delta: number) => void,
  symbols: SymbolSet,
): ReactElement {
  const type = BASIC_FOR_COLOR[color];
  const glyph = symbolElement(`basic-${color}`, color, symbols);
  if (glyph === null) throw new Error(`BasicsPanel: symbol registry has no {${color}}`);
  return createElement(
    'span',
    { key: color, className: 'mtg-manabar__color', 'data-color': color },
    createElement(
      'button',
      {
        type: 'button',
        className: 'mtg-manabar__step',
        'aria-label': cutBasicLabel(type),
        disabled: count === 0,
        onClick: (): void => {
          onAdjust(color, -1);
        },
      },
      '-',
    ),
    createElement('span', { className: 'mtg-manabar__pip', role: 'img', 'aria-label': type }, glyph),
    createElement('span', { className: 'mtg-manabar__count' }, String(count)),
    createElement(
      'button',
      {
        type: 'button',
        className: 'mtg-manabar__step',
        'aria-label': addBasicLabel(type),
        onClick: (): void => {
          onAdjust(color, 1);
        },
      },
      '+',
    ),
  );
}

function nonbasicBreakdown(
  lands: BasicsPanelProps['deck']['lands'],
  basicTotal: number,
): { readonly count: number; readonly names: readonly { readonly name: string; readonly count: number }[] } {
  const count = Math.max(0, lands.length - basicTotal);
  if (count === 0 || !Array.isArray(lands)) return { count, names: [] };
  const tally = new Map<string, number>();
  for (const item of lands) {
    if (
      item !== undefined &&
      item !== null &&
      typeof item === 'object' &&
      item.basicLandType === undefined &&
      typeof item.name === 'string' &&
      item.name.length > 0
    ) {
      tally.set(item.name, (tally.get(item.name) ?? 0) + 1);
    }
  }
  return {
    count,
    names: [...tally.entries()].map(([name, copies]) => ({ name, count: copies })),
  };
}

function portalBodyHost(): Parameters<typeof createPortal>[1] | null {
  const host = globalThis as { readonly document?: { readonly body?: unknown } };
  const body = host.document?.body;
  if (typeof body !== 'object' || body === null) return null;
  return body as Parameters<typeof createPortal>[1];
}

export function BasicsPanel(props: BasicsPanelProps): ReactElement {
  const { chosen, deck } = props;
  const symbols = props.symbols ?? DEFAULT_SYMBOL_SET;
  const noteId = useId();
  const [open, setOpen] = useState(false);
  const detailsRef = useRef<ContainerNode | null>(null);
  const sheetRef = useRef<ContainerNode | null>(null);
  useDismissable({
    open: props.collapsible === true && open,
    within: (): ContainerNode | null =>
      ({
        contains: (target: unknown): boolean =>
          detailsRef.current?.contains(target) === true || sheetRef.current?.contains(target) === true,
      }) as ContainerNode,
    onDismiss: (): void => setOpen(false),
  });
  const basicTotal = COLORS.reduce((sum, color) => sum + deck.manaBase.landsByColor[color], 0);
  const nonbasics = nonbasicBreakdown(deck.lands, basicTotal);
  const lands = createElement(
    'span',
    { className: 'mtg-manabar__lands' },
    createElement('span', { className: 'mtg-manabar__label' }, 'Lands'),
    createElement('span', { className: 'mtg-manabar__total' }, String(deck.lands.length)),
  );
  const nonbasicsLine =
    nonbasics.count > 0
      ? createElement(
          'div',
          { className: 'mtg-manabar__nonbasics' },
          nonbasics.names.length > 0
            ? `${String(basicTotal)} basic + ${String(nonbasics.count)} nonbasic (${nonbasics.names
                .map((entry) => (entry.count > 1 ? `${entry.name} ×${String(entry.count)}` : entry.name))
                .join(', ')})`
            : `${String(basicTotal)} basic + ${String(nonbasics.count)} nonbasic in deck`,
        )
      : null;
  const editor = createElement(
    'div',
    {
      ref: (node: unknown): void => {
        sheetRef.current = node as ContainerNode | null;
      },
      className: 'mtg-manabar',
      role: 'group',
      'aria-label': MANA_BASE_LABEL,
    },
    lands,
    nonbasicsLine,
    ...COLORS.map((color) =>
      basicControl(color, deck.manaBase.landsByColor[color], props.onAdjustBasics, symbols),
    ),
    chosen
      ? null
      : createElement('span', { id: noteId, className: 'mtg-manabar__note' }, BASICS_CAPTION.suggested),
    createElement('span', { className: 'mtg-toolbar__spacer' }),
    createElement(
      'button',
      {
        type: 'button',
        className: 'mtg-btn',
        disabled: !chosen,
        'aria-label': SUGGEST_BASICS_LABEL,
        ...(chosen ? {} : { 'aria-describedby': noteId }),
        onClick: props.onSuggestBasics,
      },
      'Suggest',
    ),
    props.collapsible === true
      ? createElement(
          'button',
          {
            type: 'button',
            className: 'mtg-btn mtg-basics-disclosure__close',
            'aria-label': 'Close lands',
            onClick: (): void => setOpen(false),
          },
          'Done',
        )
      : null,
  );
  const bodyHost = props.collapsible === true && open ? portalBodyHost() : null;
  return props.collapsible === true
    ? createElement(
        'details',
        {
          ref: detailsRef,
          className: 'mtg-basics-disclosure',
          open,
        },
        createElement(
          'summary',
          {
            onClick: (event: { preventDefault(): void }): void => {
              event.preventDefault();
              setOpen((was) => !was);
            },
          },
          lands,
        ),
        bodyHost !== null
          ? createPortal(
              createElement(
                'div',
                {
                  className: 'mtg-basics-portal',
                  role: 'dialog',
                  'aria-label': 'Basic lands',
                },
                editor,
              ),
              bodyHost,
            )
          : editor,
      )
    : editor;
}
