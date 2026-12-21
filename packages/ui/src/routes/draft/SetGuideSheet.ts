/**
 * Optional, skimmable Set Guide overlay sheet.
 *
 * Accessible from the set page (Cards gallery / Draft chooser) and mid-pack
 * during Draft. Closing via button, Escape, or outside press returns the player
 * to the exact pack, pick, and selection without losing any draft state.
 */
import { createElement as h, useRef } from 'react';
import type { ReactElement } from 'react';
import { useDismissable } from '../play/dismiss';
import { asContainer } from '../play/focus';
import type { ContainerNode } from '../play/focus';
import type { SetGuideData } from './set-guide';

export const SET_GUIDE_BUTTON_LABEL = 'Set guide';

export interface SetGuideSheetProps {
  readonly guide: SetGuideData;
  readonly onClose: () => void;
}

export function SetGuideSheet({ guide, onClose }: SetGuideSheetProps): ReactElement {
  const panelRef = useRef<ContainerNode | null>(null);
  useDismissable({
    open: true,
    within: (): ContainerNode | null => panelRef.current,
    onDismiss: (): void => onClose(),
  });

  return h(
    'div',
    {
      className: 'mtg-set-guide__backdrop',
      role: 'dialog',
      'aria-modal': true,
      'aria-label': `${guide.setName} Set Guide`,
      onClick: (event: { target: unknown; currentTarget: unknown }): void => {
        if (event.target === event.currentTarget) onClose();
      },
    },
    h(
      'div',
      {
        className: 'mtg-set-guide__sheet',
        ref: (node: unknown): void => {
          panelRef.current = asContainer(node);
        },
      },
      h(
        'header',
        { className: 'mtg-set-guide__head' },
        h(
          'div',
          { className: 'mtg-set-guide__title-wrap' },
          h('h2', { className: 'mtg-set-guide__title' }, `${guide.setName} — Set Guide`),
          h(
            'span',
            { className: 'mtg-set-guide__meta' },
            guide.setCode !== null
              ? `${guide.setCode} · ${String(guide.cardCount)} cards`
              : `${String(guide.cardCount)} cards`,
          ),
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'mtg-btn mtg-set-guide__close',
            autoFocus: true,
            onClick: onClose,
          },
          'Close',
        ),
      ),
      h(
        'div',
        {
          className: 'mtg-set-guide__evidence',
          'data-sparse': guide.sparse ? 'true' : 'false',
          'data-evidence': guide.evidenceKind,
        },
        h('span', { className: 'mtg-set-guide__badge' }, guide.evidenceBadge),
        h('p', { className: 'mtg-set-guide__note' }, guide.evidenceNote),
        guide.sparseNote === null
          ? null
          : h('p', { className: 'mtg-set-guide__sparse', role: 'status' }, guide.sparseNote),
      ),
      h(
        'div',
        { className: 'mtg-set-guide__body' },
        h(
          'section',
          { className: 'mtg-set-guide__section', 'aria-label': 'Supported archetypes' },
          h(
            'div',
            { className: 'mtg-set-guide__section-head' },
            h('h3', { className: 'mtg-set-guide__section-title' }, 'Supported archetypes'),
            h('span', { className: 'mtg-set-guide__tag' }, 'Heuristic'),
          ),
          guide.archetypes.length === 0
            ? h(
                'p',
                { className: 'mtg-set-guide__empty' },
                'No multicolor signpost pairs detected in this pool.',
              )
            : h(
                'ul',
                { className: 'mtg-set-guide__list' },
                ...guide.archetypes.map((arch) =>
                  h(
                    'li',
                    { key: arch.colors, className: 'mtg-set-guide__item' },
                    h(
                      'div',
                      { className: 'mtg-set-guide__item-head' },
                      h('span', { className: 'mtg-set-guide__colors' }, arch.colors),
                      h('strong', { className: 'mtg-set-guide__item-name' }, arch.label),
                    ),
                    h('p', { className: 'mtg-set-guide__item-plan' }, arch.plan),
                    arch.signposts.length === 0
                      ? null
                      : h(
                          'p',
                          { className: 'mtg-set-guide__item-sub' },
                          `Signposts: ${arch.signposts.join(', ')}`,
                        ),
                  ),
                ),
              ),
        ),
        h(
          'section',
          { className: 'mtg-set-guide__section', 'aria-label': 'Signature mechanics' },
          h(
            'div',
            { className: 'mtg-set-guide__section-head' },
            h('h3', { className: 'mtg-set-guide__section-title' }, 'Signature mechanics'),
            h('span', { className: 'mtg-set-guide__tag' }, 'From card text'),
          ),
          guide.mechanics.length === 0
            ? h(
                'p',
                { className: 'mtg-set-guide__empty' },
                'No recurring non-evergreen mechanics detected in this card pool.',
              )
            : h(
                'ul',
                { className: 'mtg-set-guide__list' },
                ...guide.mechanics.map((mech) =>
                  h(
                    'li',
                    { key: mech.name, className: 'mtg-set-guide__item' },
                    h(
                      'div',
                      { className: 'mtg-set-guide__item-head' },
                      h('strong', { className: 'mtg-set-guide__item-name' }, mech.name),
                      h('span', { className: 'mtg-set-guide__count' }, `${String(mech.count)} cards`),
                    ),
                    h('p', { className: 'mtg-set-guide__item-plan' }, mech.summary),
                    mech.examples.length === 0
                      ? null
                      : h(
                          'p',
                          { className: 'mtg-set-guide__item-sub' },
                          `Examples: ${mech.examples.join(', ')}`,
                        ),
                  ),
                ),
              ),
        ),
        h(
          'section',
          { className: 'mtg-set-guide__section', 'aria-label': 'Key pulls' },
          h(
            'div',
            { className: 'mtg-set-guide__section-head' },
            h('h3', { className: 'mtg-set-guide__section-title' }, 'Key pulls'),
            h(
              'span',
              { className: 'mtg-set-guide__tag' },
              guide.evidenceKind === 'unranked' ? 'Unranked · rarity only' : 'Format strength',
            ),
          ),
          guide.keyPulls.length === 0
            ? h('p', { className: 'mtg-set-guide__empty' }, 'No key pulls identified for this pool.')
            : h(
                'ul',
                { className: 'mtg-set-guide__list' },
                ...guide.keyPulls.map((pull) =>
                  h(
                    'li',
                    { key: pull.id, className: 'mtg-set-guide__item' },
                    h(
                      'div',
                      { className: 'mtg-set-guide__item-head' },
                      h('strong', { className: 'mtg-set-guide__item-name' }, pull.name),
                      h(
                        'span',
                        { className: 'mtg-set-guide__count' },
                        pull.value !== null ? `${pull.value.toFixed(1)}/5` : (pull.rarity ?? 'Unranked'),
                      ),
                    ),
                    h('p', { className: 'mtg-set-guide__item-sub' }, pull.reason),
                  ),
                ),
              ),
        ),
      ),
    ),
  );
}
