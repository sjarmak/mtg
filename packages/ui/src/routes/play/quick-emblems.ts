import { createElement as h } from 'react';
import type { ReactElement } from 'react';
import {
  isQuickFormatEmblem,
  normalizeQuickEmblems,
  QUICK_FORMAT_EMBLEM_META,
  QUICK_FORMAT_EMBLEMS,
  type QuickFormatEmblem,
} from '@mtg/kernel';

export const QUICK_EMBLEM_TOGGLES_LABEL = 'Quick Format Emblems';
export const QUICK_EMBLEM_HUD_LABEL = 'Active format emblems';
export const QUICK_EMBLEM_PARAM = 'emblems';

export function encodeQuickEmblemsParam(emblems: readonly QuickFormatEmblem[] | undefined): string {
  const normalized = normalizeQuickEmblems(emblems);
  return normalized.join(',');
}

export function decodeQuickEmblemsParam(raw: string | undefined): readonly QuickFormatEmblem[] {
  if (raw === undefined || raw.trim().length === 0) return [];
  const parsed: QuickFormatEmblem[] = [];
  for (const part of raw.split(',')) {
    const trimmed = part.trim();
    if (isQuickFormatEmblem(trimmed)) parsed.push(trimmed);
  }
  return normalizeQuickEmblems(parsed);
}

export function toggleQuickEmblem(
  current: readonly QuickFormatEmblem[],
  emblem: QuickFormatEmblem,
): readonly QuickFormatEmblem[] {
  const exists = current.includes(emblem);
  const next = exists ? current.filter((item) => item !== emblem) : [...current, emblem];
  return normalizeQuickEmblems(next);
}

export function formatQuickEmblemSummary(emblems: readonly QuickFormatEmblem[]): string {
  const normalized = normalizeQuickEmblems(emblems);
  if (normalized.length === 0) return '';
  return normalized.map((id) => QUICK_FORMAT_EMBLEM_META[id].badge).join(', ');
}

export interface QuickEmblemTogglesProps {
  readonly emblems: readonly QuickFormatEmblem[];
  readonly onChange: (next: readonly QuickFormatEmblem[]) => void;
  readonly compact?: boolean;
  readonly label?: string;
}

export function QuickEmblemToggles(props: QuickEmblemTogglesProps): ReactElement {
  const normalized = normalizeQuickEmblems(props.emblems);
  const label = props.label ?? QUICK_EMBLEM_TOGGLES_LABEL;
  const activeNotes = normalized.map(
    (id) => `${QUICK_FORMAT_EMBLEM_META[id].name}: ${QUICK_FORMAT_EMBLEM_META[id].description}`,
  );

  return h(
    'div',
    {
      className: 'mtg-quick-emblems',
      ...(props.compact === true ? { 'data-compact': 'true' } : {}),
    },
    h(
      'div',
      { className: 'mtg-quick-emblems__head' },
      h('span', { className: 'mtg-quick-emblems__title' }, label),
      normalized.length > 0
        ? h(
            'button',
            {
              type: 'button',
              className: 'mtg-btn mtg-quick-emblems__clear',
              onClick: () => props.onChange([]),
            },
            'Clear',
          )
        : null,
    ),
    h(
      'div',
      {
        className: 'mtg-quick-emblems__pills',
        role: 'group',
        'aria-label': label,
      },
      ...QUICK_FORMAT_EMBLEMS.map((id) => {
        const meta = QUICK_FORMAT_EMBLEM_META[id];
        const active = normalized.includes(id);
        return h(
          'button',
          {
            key: id,
            type: 'button',
            className: 'mtg-btn mtg-quick-emblems__pill',
            'aria-pressed': active,
            'data-emblem': id,
            ...(active ? { 'data-variant': 'primary' } : {}),
            title: meta.description,
            onClick: () => props.onChange(toggleQuickEmblem(normalized, id)),
          },
          meta.name,
        );
      }),
    ),
    h(
      'p',
      { className: 'mtg-quick-emblems__note' },
      activeNotes.length > 0 ? activeNotes.join(' ') : 'Optional rules modifiers applied to both players.',
    ),
  );
}

/** Understated in-game HUD badges shown when Quick Format Emblems are enabled. */
export function QuickEmblemHud(props: {
  readonly emblems: readonly QuickFormatEmblem[];
}): ReactElement | null {
  const normalized = normalizeQuickEmblems(props.emblems);
  if (normalized.length === 0) return null;
  return h(
    'div',
    {
      className: 'mtg-emblem-hud',
      role: 'group',
      'aria-label': QUICK_EMBLEM_HUD_LABEL,
    },
    ...normalized.map((id) => {
      const meta = QUICK_FORMAT_EMBLEM_META[id];
      return h(
        'span',
        {
          key: id,
          className: 'mtg-emblem-hud__pill',
          'data-emblem': id,
          title: `${meta.name}: ${meta.description}`,
          'aria-label': `${meta.name}: ${meta.description}`,
        },
        meta.badge,
      );
    }),
  );
}

/** Full-text emblem rules summary shown inside the Play rail's Game menu. */
export function QuickEmblemRailSummary(props: {
  readonly emblems: readonly QuickFormatEmblem[];
}): ReactElement | null {
  const normalized = normalizeQuickEmblems(props.emblems);
  if (normalized.length === 0) return null;
  return h(
    'section',
    {
      className: 'mtg-rail-emblems',
      'aria-label': QUICK_EMBLEM_HUD_LABEL,
    },
    h('h3', { className: 'mtg-rail-emblems__title' }, 'Format Emblems'),
    h(
      'ul',
      { className: 'mtg-rail-emblems__list' },
      ...normalized.map((id) => {
        const meta = QUICK_FORMAT_EMBLEM_META[id];
        return h(
          'li',
          { key: id, className: 'mtg-rail-emblems__item' },
          h('strong', { className: 'mtg-rail-emblems__name' }, meta.name),
          h('span', { className: 'mtg-rail-emblems__desc' }, meta.description),
        );
      }),
    ),
  );
}
