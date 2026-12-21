/**
 * A card's full view (space economy #6, shared by phone and desktop).
 *
 * Opened by a mouse double-click or two touches on a hand card, and closed by
 * a press outside the card or by Escape. A touch inspection must not submit
 * the hand card's move on the first tap.
 */
import { createElement, Fragment, useCallback, useEffect, useRef, useState } from 'react';
import type { MouseEvent, PointerEvent, ReactElement, ReactNode } from 'react';
import {
  adventureFaceOf,
  hasTransformBackFace,
  isSpellCard,
  isSplitRoom,
  modalBackFaceOf,
  modalLandFaceOf,
  splitRoomFaceOf,
  splitSpellFaceOf,
  transformedBackFaceOf,
} from '@mtg/dsl';
import type { Card as DslCard } from '@mtg/dsl';
import { Card } from '../../card/Card';
import type { ArtCropFraming } from '../../card/Card';
import { FaceFlip } from '../../card/FaceFlip';
import { LONG_PRESS_MS, REPEAT_PRESS_MS } from '../../card/press';
import { useDismissable } from './dismiss';
import { asClosest, asContainer } from './focus';
import type { ContainerNode } from './focus';
import type { InspectedCard } from './inspect';
import { inspectedKey } from './inspect';

export const FULL_VIEW_SUFFIX = 'full card';

export interface FullView {
  readonly key: string | null;
  readonly open: (key: string) => void;
  readonly onDoubleClick: (event: { readonly target: unknown }) => void;
  readonly close: () => void;
}

export function useFullView(): FullView {
  const [key, setKey] = useState<string | null>(null);
  const open = useCallback((found: string): void => {
    setKey(found);
  }, []);
  const onDoubleClick = useCallback((event: { readonly target: unknown }): void => {
    const found = inspectedKey(event.target);
    if (found !== null) setKey(found);
  }, []);
  const close = useCallback((): void => setKey(null), []);
  return { key, open, onDoubleClick, close };
}

/** Split an ordinary hand tap from an inspection without committing the first tap. */
export function useHandTouchInspect(
  select: (key: string) => void,
  inspect: FullView['onDoubleClick'],
  inspectInRail: (event: { target: unknown; currentTarget: unknown }) => void,
  enabled: boolean,
  revision: number,
): {
  readonly onTouchClick: (event: MouseEvent) => void;
  readonly onPointerDownCapture: (event: PointerEvent) => void;
  readonly onDoubleClickCapture: (event: MouseEvent) => void;
} {
  const pending = useRef<{ key: string; timer: ReturnType<typeof setTimeout> } | null>(null);
  const downAt = useRef(0);
  const inspectedTouch = useRef<string | null>(null);
  const clear = useCallback((): void => {
    if (pending.current !== null) clearTimeout(pending.current.timer);
    pending.current = null;
  }, []);
  useEffect(() => clear, [clear, enabled, revision]);

  function handFace(target: unknown): ReturnType<typeof asClosest> {
    return asClosest(asClosest(target)?.closest('[data-slot="hand"] > .mtg-card'));
  }

  return {
    onPointerDownCapture(event): void {
      inspectedTouch.current = null;
      if (!enabled || event.pointerType !== 'touch') return;
      downAt.current = Date.now();
      if (pending.current === null) return;
      const card = handFace(event.target);
      // Do not also run the card's repeat-press activation on the second touch.
      if (card !== null && inspectedKey(card) === pending.current.key) event.stopPropagation();
    },
    onDoubleClickCapture(event): void {
      if (inspectedTouch.current === null || inspectedKey(event.target) !== inspectedTouch.current) return;
      // Chromium may also synthesize a mouse double click for those touches.
      inspectedTouch.current = null;
      event.stopPropagation();
    },
    onTouchClick(event): void {
      if (
        !enabled ||
        (event.nativeEvent as { pointerType?: string }).pointerType !== 'touch' ||
        Date.now() - downAt.current >= LONG_PRESS_MS
      )
        return;
      const card = handFace(event.target);
      const key = inspectedKey(card);
      if (key === null) return;
      const repeated = pending.current?.key === key;
      clear();
      if (repeated) {
        inspectedTouch.current = key;
        event.stopPropagation();
        inspect(event);
        return;
      }
      const interactive = card !== null && card.closest('[data-interactive="true"]') !== null;
      // Opening the rail on the first inert tap can move the hand as well.
      event.stopPropagation();
      const { target, currentTarget } = event;
      pending.current = {
        key,
        timer: setTimeout(() => {
          pending.current = null;
          if (interactive) select(key);
          else inspectInRail({ target, currentTarget });
        }, REPEAT_PRESS_MS),
      };
    },
  };
}

export interface InspectedFace {
  readonly card: DslCard;
  readonly isTransformedBackFace: boolean;
  /** True for subfaces (Split, Aftermath, Room, Adventure) that share the physical card's front art. */
  readonly usesFrontArt?: boolean;
  /** Framing hint for split/aftermath illustrations whose art crop carries both halves side-by-side. */
  readonly artFraming?: ArtCropFraming;
}

export function inspectFaceEntriesFor(
  card: DslCard,
  otherFaces: readonly DslCard[] = [],
): readonly InspectedFace[] {
  const isAftermath = isSpellCard(card) && card.splitSpell?.aftermath === true;
  const isSplitOrRoom = (isSpellCard(card) && card.splitSpell !== undefined) || isSplitRoom(card);
  const transformedBack =
    card.kind === 'battle' || hasTransformBackFace(card) ? transformedBackFaceOf(card) : null;
  const frontIsTransformedBack = otherFaces.some(
    (entry) => 'backFace' in entry && entry.backFace !== undefined && entry.backFace.name === card.name,
  );
  const candidates: readonly {
    readonly card: DslCard | null;
    readonly isTransformedBackFace: boolean;
    readonly usesFrontArt?: boolean;
    readonly artFraming?: ArtCropFraming;
  }[] = [
    { card: modalLandFaceOf(card), isTransformedBackFace: false },
    { card: modalBackFaceOf(card), isTransformedBackFace: false },
    { card: transformedBack, isTransformedBackFace: true },
    { card: adventureFaceOf(card), isTransformedBackFace: false, usesFrontArt: true },
    ...(isSpellCard(card) && card.splitSpell !== undefined
      ? [
          {
            card: splitSpellFaceOf(card, 0),
            isTransformedBackFace: false,
            usesFrontArt: true,
            artFraming: (isAftermath ? 'aftermath-left' : 'split-left') as ArtCropFraming,
          },
          {
            card: splitSpellFaceOf(card, 1),
            isTransformedBackFace: false,
            usesFrontArt: true,
            artFraming: (isAftermath ? 'aftermath-right' : 'split-right') as ArtCropFraming,
          },
        ]
      : []),
    ...(isSplitRoom(card)
      ? [
          {
            card: splitRoomFaceOf(card, 0),
            isTransformedBackFace: false,
            usesFrontArt: true,
            artFraming: 'split-left' as ArtCropFraming,
          },
          {
            card: splitRoomFaceOf(card, 1),
            isTransformedBackFace: false,
            usesFrontArt: true,
            artFraming: 'split-right' as ArtCropFraming,
          },
        ]
      : []),
    ...otherFaces.map((entry) => ({ card: entry, isTransformedBackFace: false })),
  ];
  const frontFraming: ArtCropFraming | undefined = isAftermath
    ? 'aftermath-combined'
    : isSplitOrRoom
      ? 'split-combined'
      : undefined;
  const faces: InspectedFace[] = [
    {
      card,
      isTransformedBackFace: frontIsTransformedBack,
      ...(frontFraming === undefined ? {} : { artFraming: frontFraming }),
    },
  ];
  const seen = new Set<string>([card.name]);
  for (const candidate of candidates) {
    if (candidate.card === null || seen.has(candidate.card.name)) continue;
    seen.add(candidate.card.name);
    faces.push({
      card: candidate.card,
      isTransformedBackFace: candidate.isTransformedBackFace,
      ...(candidate.usesFrontArt === true ? { usesFrontArt: true } : {}),
      ...(candidate.artFraming === undefined ? {} : { artFraming: candidate.artFraming }),
    });
  }
  return faces;
}

export function inspectFacesFor(card: DslCard, otherFaces: readonly DslCard[] = []): readonly DslCard[] {
  return inspectFaceEntriesFor(card, otherFaces).map((entry) => entry.card);
}

export function ReadCard({
  inspected,
  onSelect,
}: {
  readonly inspected: InspectedCard;
  readonly onSelect?: () => void;
}): ReactElement {
  const { card, art, stats, lore, loyalty, otherFaces } = inspected;
  const faces = inspectFaceEntriesFor(card, otherFaces);
  const [index, setIndex] = useState(0);
  const activeIndex = index < faces.length ? index : 0;
  const active = faces[activeIndex] ?? { card, isTransformedBackFace: false };
  const activeArt =
    activeIndex === 0 || active.usesFrontArt === true
      ? art
      : activeIndex === 1
        ? (art?.backArt ?? null)
        : null;
  return createElement(
    Fragment,
    null,
    createElement(Card, {
      card: active.card,
      art: activeArt,
      size: 'full',
      ...(inspected.foil === undefined ? {} : { foil: inspected.foil }),
      ...(active.artFraming === undefined ? {} : { artCrop: active.artFraming }),
      ...(active.isTransformedBackFace ? { omitManaCost: true } : {}),
      ...(activeIndex !== 0 || stats === undefined ? {} : { stats }),
      ...(activeIndex !== 0 || lore === undefined ? {} : { lore }),
      ...(activeIndex !== 0 || loyalty === undefined ? {} : { loyalty }),
      ...(onSelect === undefined ? {} : { onSelect }),
    }),
    faces.length < 2
      ? null
      : createElement(FaceFlip, {
          cardName: card.name,
          faces: faces.map((entry) => entry.card.name),
          index: activeIndex,
          onFlip: setIndex,
        }),
  );
}

interface GuardDocument {
  addEventListener(
    type: 'pointerup' | 'click',
    handler: (event: { preventDefault?: () => void; stopPropagation?: () => void }) => void,
    options?: boolean | { capture?: boolean; once?: boolean },
  ): void;
  removeEventListener(
    type: 'pointerup' | 'click',
    handler: (event: { preventDefault?: () => void; stopPropagation?: () => void }) => void,
    options?: boolean | { capture?: boolean; once?: boolean },
  ): void;
}

/**
 * Closing a modal card reader on `pointerdown` unmounts its scrim before the
 * browser's follow-up `click` arrives; wait for the matching `pointerup` and
 * swallow that single tap's `click` so it cannot hit Pass or Cancel beneath.
 */
function armBackdropClickGuard(): void {
  const doc = (globalThis as { readonly document?: unknown }).document as Partial<GuardDocument> | undefined;
  if (
    doc === undefined ||
    doc === null ||
    typeof doc.addEventListener !== 'function' ||
    typeof doc.removeEventListener !== 'function'
  )
    return;
  const swallow = (event: { preventDefault?: () => void; stopPropagation?: () => void }): void => {
    event.preventDefault?.();
    event.stopPropagation?.();
  };
  // Attach immediately because unmounting the scrim on `pointerdown` detaches it
  // before `pointerup` can bubble to `document`; `{ once: true }` + short timeout
  // swallows only this tap's follow-up `click`.
  doc.addEventListener('click', swallow, { capture: true, once: true });
  setTimeout(() => {
    doc.removeEventListener?.('click', swallow, true);
  }, 50);
}

export function FullCardView(props: {
  readonly card: InspectedCard;
  readonly onClose: () => void;
  readonly phone?: boolean;
  readonly showClose?: boolean;
  readonly controls?: ReactNode;
}): ReactElement {
  const box = useRef<ContainerNode | null>(null);
  const { onClose } = props;
  const onDismiss = useCallback(
    (via: 'escape' | 'outside'): void => {
      if (via === 'outside') armBackdropClickGuard();
      onClose();
    },
    [onClose],
  );
  useDismissable({ open: true, within: (): ContainerNode | null => box.current, onDismiss });
  const { card } = props;
  const closeVisible = props.phone === true || props.showClose === true;
  return createElement(
    'div',
    {
      className: 'mtg-fullview',
      role: 'dialog',
      'aria-label': `${card.card.name}, ${FULL_VIEW_SUFFIX}`,
      'aria-modal': props.phone === true ? true : undefined,
      onKeyDown: (event: { readonly key?: string; stopPropagation?: () => void }): void => {
        if (event.key !== 'Escape') return;
        event.stopPropagation?.();
        onClose();
      },
      onClick: (event: {
        readonly target: unknown;
        readonly currentTarget: unknown;
        stopPropagation?: () => void;
      }): void => {
        if (event.target !== event.currentTarget) return;
        event.stopPropagation?.();
        onClose();
      },
    },
    createElement(
      'div',
      {
        className: 'mtg-fullview__card',
        ref: (node: unknown): void => {
          box.current = asContainer(node);
        },
      },
      createElement(ReadCard, { key: card.key, inspected: card }),
      props.controls ?? null,
      closeVisible
        ? createElement(
            'button',
            {
              className: 'mtg-btn mtg-fullview__close',
              type: 'button',
              autoFocus: props.phone === true,
              onClick: props.onClose,
            },
            'Close',
          )
        : null,
    ),
  );
}
