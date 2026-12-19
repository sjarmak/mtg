/**
 * The staged cast, drawn where the picker is drawn.
 *
 * It reuses `.mtg-picker`'s box outright — the placement, the width, the fixed
 * positioning that a scrolling zone body cannot clip, and the `data-picking`
 * mark on the slot it hangs off — because all of that was measured for exactly
 * this job (`styles/board/picker.ts` carries the numbers) and a second box in a
 * second corner would be a second set of measurements to keep true. What this
 * file adds is the inside: which step the player is on, what that step is
 * asking, and the two ways out of it.
 *
 * **Every step names itself and the steps around it.** The head is an ordered
 * list of the stages this cast has, with the current one marked `aria-current`,
 * because a player who is being asked one question at a time has to be able to
 * see that there is another one coming and that it is not the last chance to
 * stop. It is also what makes "walks the stages in order" a thing a test can
 * read rather than a claim about control flow.
 *
 * **Back and Cancel are both offered, and they are not the same control.** Back
 * returns to the previous question and keeps everything answered before it;
 * Cancel drops the whole cast. Neither one has touched the kernel — a staged
 * cast is interaction state that has never left this surface, so there is
 * nothing to take back and no commit boundary to check. `selection.ts` carries
 * that distinction at more length, and `mtg-bz2.15`'s undo control is the other
 * mechanism entirely: it rewinds decisions the kernel has already applied.
 *
 * The one button here that submits anything is `choice-button.ts`'s, carrying
 * the index of the single enumerated cast the answers leave standing. A rail
 * press and the last press of this panel are therefore the same button
 * dispatching the same integer, which is what keeps a game played through the
 * panel replayable on the recording alone.
 */
import { createElement, Fragment, useEffect, useLayoutEffect, useRef } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { choiceLabel } from './choice-button';
import { triggerHaptic } from '../../haptics';
import { targetKey } from './cast';
import type { CastPick, CastPlan, CastStage, CastStep } from './cast';

/** The accessible name of the panel holding a cast in progress. */
export function castLabel(cardName: string): string {
  return `Casting ${cardName}`;
}

/** The control that takes back the last answer without dropping the cast. */
export const CAST_BACK_LABEL = 'Back a step';

/** The control that drops the cast entirely, named so it says what it drops. */
export function castCancelLabel(cardName: string): string {
  return `Cancel casting ${cardName}`;
}

/** The control that opens the full card reader from a cast modal. */
export function castInspectLabel(cardName: string): string {
  return `Inspect ${cardName}`;
}

/**
 * What each stage is called on screen.
 *
 * The words live here and which stages a cast has lives in `cast.ts`, which is
 * the same split every other panel on this surface keeps: a stage nobody can
 * enter is a question about the rules, and what to call one is a question about
 * the strip. Keyed by `CastStep`, so a fourth stage cannot be drawn nameless.
 */
const STEP_NAMES: Readonly<Record<CastStep, string>> = {
  mode: 'Mode',
  targets: 'Targets',
  pay: 'Payment',
};

/**
 * What the payment will actually do, in one line.
 *
 * The taps come from the kernel's own plan for this cost in this position, so
 * the lands named here are the lands `onCastSpell` turns sideways.
 *
 * The empty case says what it can prove rather than guessing why. An empty plan
 * means the mana is already there — from a land tapped by hand, or from a cost
 * of nothing at all — and this panel is not carrying the pool, so it states the
 * fact it has: no land is about to turn. Naming the pool would be a sentence
 * that is false on a free spell.
 */
function paymentLine(plan: CastPlan): string {
  if (plan.taps.length === 0) return 'No land needs tapping';
  return `Taps ${plan.taps.map((tap) => tap.name).join(', ')}`;
}

function stepList(stage: CastStage): ReactElement {
  const names = stage.steps.map((step) => STEP_NAMES[step]);
  const current = STEP_NAMES[stage.kind];
  return createElement(
    'ol',
    // The role is stated because the sheet takes the markers off, and a list
    // with `list-style: none` loses its list semantics in WebKit — the steps
    // would stop being announced as one ordered set, which is the whole of what
    // this strip is for.
    { className: 'mtg-cast__steps', role: 'list' },
    ...names.map((name) =>
      createElement(
        'li',
        {
          key: name,
          className: 'mtg-cast__step',
          ...(name === current ? { 'aria-current': 'step' as const } : {}),
        },
        name,
      ),
    ),
  );
}

/** One answer on offer: what the button reads, and what pressing it records. */
interface CastAnswer {
  readonly key: string;
  readonly label: string;
  readonly pick: CastPick;
}

/**
 * A question and the answers to it, which is the shape of both stages that ask
 * one. Shared rather than written twice because the focus rule below is one
 * rule: a mode question and a target question are the same question to a
 * keyboard, and two copies of it could come apart.
 */
function askBody(ask: string, answers: readonly CastAnswer[], onPick: (pick: CastPick) => void): ReactNode {
  return createElement(
    Fragment,
    null,
    createElement('p', { className: 'mtg-cast__ask' }, ask),
    createElement(
      'div',
      { className: 'mtg-picker__list' },
      ...answers.map((answer, at) =>
        createElement(
          'button',
          {
            key: answer.key,
            type: 'button',
            className: 'mtg-choice',
            // The first candidate takes the ring for the reason the picker's
            // first option does: a panel that opens behind the keyboard is a
            // panel the keyboard has to go looking for.
            ...(at === 0 ? { autoFocus: true } : {}),
            onClick: (event: { readonly currentTarget?: unknown }): void => {
              (event.currentTarget as { readonly blur?: () => void } | null)?.blur?.();
              onPick(answer.pick);
            },
          },
          choiceLabel(answer.label),
        ),
      ),
    ),
  );
}

function targetsBody(
  stage: Extract<CastStage, { kind: 'targets' }>,
  onPick: (pick: CastPick) => void,
): ReactNode {
  const answers = stage.candidates
    .filter((candidate) => candidate.target === null || candidate.target.kind === 'player')
    .map((candidate): CastAnswer => ({
      key: targetKey(candidate.target),
      label: candidate.label,
      pick: { kind: 'target', slot: stage.slot, target: candidate.target },
    }));
  return createElement(
    Fragment,
    null,
    createElement('p', { className: 'mtg-cast__ask' }, stage.ask),
    createElement('p', { className: 'mtg-sr-only', role: 'status' }, 'Choose a highlighted card or player'),
    answers.length === 0 ? null : askBody('', answers, onPick),
  );
}

function modeBody(stage: Extract<CastStage, { kind: 'mode' }>, onPick: (pick: CastPick) => void): ReactNode {
  const answers = stage.choices.map((choice): CastAnswer => ({
    key: `mode:${String(choice.mode)}`,
    label: choice.label,
    pick: { kind: 'mode', mode: choice.mode },
  }));
  return askBody(stage.ask, answers, onPick);
}

function CastConfirmButton(props: { readonly cardName: string; readonly onCast: () => void }): ReactElement {
  const pressed = useRef(false);
  return createElement(
    'button',
    {
      type: 'button',
      className: 'mtg-btn',
      'data-variant': 'primary',
      'aria-label': `Cast ${props.cardName}`,
      onPointerDown: (): void => {
        pressed.current = true;
      },
      onPointerCancel: (): void => {
        pressed.current = false;
      },
      onClick: (event: { readonly detail: number; readonly currentTarget?: unknown }): void => {
        // A repeat tap on the card can mount this button before that tap's click.
        // Do not let the newly drawn button submit a gesture that started on the card.
        const armed = pressed.current;
        pressed.current = false;
        if (armed || event.detail === 0) {
          (event.currentTarget as { readonly blur?: () => void } | null)?.blur?.();
          triggerHaptic('medium');
          props.onCast();
        }
      },
    },
    'Cast',
  );
}

export function inlineCastControls(
  cardName: string,
  onCast: () => void,
  onCancel: () => void,
  onBack: (() => void) | null = null,
  details?: ReactNode,
  inspectKey?: string,
): ReactElement {
  return createElement(InlineCastControls, { cardName, onCast, onCancel, onBack, details, inspectKey });
}

interface CastBox {
  getBoundingClientRect(): { readonly left: number; readonly width: number };
}

interface CastDock extends CastBox {
  readonly firstElementChild: CastBox | null;
  readonly previousElementSibling: {
    querySelector(selector: string): CastBox | null;
    addEventListener(type: 'scroll', listener: () => void, capture: true): void;
    removeEventListener(type: 'scroll', listener: () => void, capture: true): void;
  } | null;
  readonly style: { setProperty(name: string, value: string): void };
}

interface PopoverNode {
  getBoundingClientRect(): {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
  };
  contains(target: unknown): boolean;
  readonly style: { setProperty(name: string, value: string): void };
}

interface ComputedPopoverStyle {
  readonly scrollMarginTop?: string;
  readonly scrollMarginRight?: string;
  readonly scrollMarginBottom?: string;
  readonly scrollMarginLeft?: string;
  getPropertyValue?(name: string): string;
}

interface PopoverHost {
  readonly innerWidth?: number;
  readonly innerHeight?: number;
  readonly getComputedStyle?: (element: PopoverNode) => ComputedPopoverStyle;
  readonly document?: {
    querySelector(selector: string): PopoverNode | null;
    addEventListener(
      type: string,
      listener: (event: { readonly target?: unknown }) => void,
      capture?: boolean,
    ): void;
    removeEventListener(
      type: string,
      listener: (event: { readonly target?: unknown }) => void,
      capture?: boolean,
    ): void;
  };
  readonly addEventListener?: (type: string, listener: () => void) => void;
  readonly removeEventListener?: (type: string, listener: () => void) => void;
  readonly ResizeObserver?: new (callback: () => void) => {
    observe(target: PopoverNode): void;
    disconnect(): void;
  };
}

export interface PopoverInsets {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

export interface PopoverBounds {
  readonly viewportWidth: number;
  readonly viewportHeight: number;
  readonly popoverWidth: number;
  readonly popoverHeight: number;
  readonly anchor: {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
  };
  readonly insets: PopoverInsets;
  readonly margin?: number;
}

const ZERO_INSETS: PopoverInsets = { top: 0, right: 0, bottom: 0, left: 0 };

function parseInsetPx(value: string | undefined): number {
  if (value === undefined) return 0;
  const trimmed = value.trim();
  if (!/^-?\d+(?:\.\d+)?px$/i.test(trimmed)) return 0;
  const parsed = Number.parseFloat(trimmed);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function readPopoverInsets(host: PopoverHost, pop: PopoverNode): PopoverInsets {
  const style = host.getComputedStyle?.(pop);
  if (style === undefined) return ZERO_INSETS;
  return {
    top: Math.max(
      parseInsetPx(style.scrollMarginTop),
      parseInsetPx(style.getPropertyValue?.('--popover-safe-top')),
    ),
    right: Math.max(
      parseInsetPx(style.scrollMarginRight),
      parseInsetPx(style.getPropertyValue?.('--popover-safe-right')),
    ),
    bottom: Math.max(
      parseInsetPx(style.scrollMarginBottom),
      parseInsetPx(style.getPropertyValue?.('--popover-safe-bottom')),
    ),
    left: Math.max(
      parseInsetPx(style.scrollMarginLeft),
      parseInsetPx(style.getPropertyValue?.('--popover-safe-left')),
    ),
  };
}

/** Clamps a card popover within the safe viewport bounds on both axes. */
export function clampPopoverPosition(bounds: PopoverBounds): { readonly left: number; readonly top: number } {
  const margin = bounds.margin ?? 8;
  const minLeft = bounds.insets.left + margin;
  const minTop = bounds.insets.top + margin;
  const maxLeft = Math.max(
    minLeft,
    bounds.viewportWidth - bounds.insets.right - bounds.popoverWidth - margin,
  );
  const maxTop = Math.max(
    minTop,
    bounds.viewportHeight - bounds.insets.bottom - bounds.popoverHeight - margin,
  );
  const rawLeft = bounds.anchor.left + bounds.anchor.width / 2 - bounds.popoverWidth / 2;
  const rawTop = bounds.anchor.top + bounds.anchor.height / 2 - bounds.popoverHeight / 2;
  return {
    left: Math.round(Math.max(minLeft, Math.min(maxLeft, rawLeft))),
    top: Math.round(Math.max(minTop, Math.min(maxTop, rawTop))),
  };
}

function escapeAttr(value: string): string {
  return value.replaceAll('\\', '\\\\').replaceAll('"', '\\"');
}

function findAnchor(host: PopoverHost, anchorKey: string): PopoverNode | null {
  const escaped = escapeAttr(anchorKey);
  return (
    host.document?.querySelector(`[data-permanent-key="${escaped}"] > .mtg-card`) ??
    host.document?.querySelector(`[data-permanent-key="${escaped}"]`) ??
    null
  );
}

/**
 * Floating card-action modal anchored directly over the clicked card itself,
 * clamped within the viewport so it is never clipped by a scrolling zone.
 */
export function CardPopover(props: {
  readonly anchorKey: string;
  readonly dismissable?: boolean;
  readonly onDismiss?: () => void;
  readonly children?: ReactNode;
}): ReactElement {
  const box = useRef<PopoverNode | null>(null);
  const { anchorKey, dismissable = true, onDismiss } = props;

  useLayoutEffect(() => {
    const host = globalThis as PopoverHost;
    const pop = box.current;
    if (pop === null || host.document === undefined) return undefined;
    const measure = (): void => {
      const anchor = findAnchor(host, anchorKey);
      const popRect = pop.getBoundingClientRect();
      const vw = host.innerWidth ?? 0;
      const vh = host.innerHeight ?? 0;
      if (anchor === null || vw === 0 || vh === 0) return;
      const cardRect = anchor.getBoundingClientRect();
      if (cardRect.width === 0 && cardRect.height === 0) return;
      const insets = readPopoverInsets(host, pop);
      const { left, top } = clampPopoverPosition({
        viewportWidth: vw,
        viewportHeight: vh,
        popoverWidth: popRect.width,
        popoverHeight: popRect.height,
        anchor: cardRect,
        insets,
      });
      pop.style.setProperty('--popover-x', `${String(left)}px`);
      pop.style.setProperty('--popover-y', `${String(top)}px`);
    };
    measure();
    const anchor = findAnchor(host, anchorKey);
    const Observer = host.ResizeObserver;
    const observer = Observer === undefined ? undefined : new Observer(measure);
    observer?.observe(pop);
    if (anchor !== null) observer?.observe(anchor);
    host.addEventListener?.('resize', measure);
    host.addEventListener?.('orientationchange', measure);
    host.document.addEventListener('scroll', measure, true);
    return () => {
      observer?.disconnect();
      host.removeEventListener?.('resize', measure);
      host.removeEventListener?.('orientationchange', measure);
      host.document?.removeEventListener('scroll', measure, true);
    };
  }, [anchorKey]);

  useEffect(() => {
    if (!dismissable || onDismiss === undefined) return undefined;
    const host = globalThis as PopoverHost;
    const doc = host.document;
    if (doc === undefined) return undefined;
    const onPointerDown = (event: { readonly target?: unknown }): void => {
      const target = event.target;
      if (target === undefined || target === null) return;
      if (box.current?.contains(target) === true) return;
      const anchor = findAnchor(host, anchorKey);
      if (anchor?.contains(target) === true) return;
      if (doc.querySelector('.mtg-fullview') !== null) return;
      onDismiss();
    };
    doc.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      doc.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [anchorKey, dismissable, onDismiss]);

  return createElement(
    'div',
    {
      className: 'mtg-card-popover',
      'data-anchor-key': anchorKey,
      ref: box,
    },
    props.children,
  );
}

export function HandCast(props: { readonly coarse: boolean; readonly children?: ReactNode }): ReactElement {
  const dock = useRef<CastDock | null>(null);
  useLayoutEffect(() => {
    const row = dock.current;
    const hand = row?.previousElementSibling;
    const controls = row?.firstElementChild;
    const face = hand?.querySelector('.mtg-slot:has(> .mtg-card[data-selected="true"])');
    if (props.coarse || !row || !hand || !face || !controls) return;
    const measure = (): void => {
      const bounds = row.getBoundingClientRect();
      const max = bounds.width - controls.getBoundingClientRect().width;
      const offset = Math.max(0, Math.min(max, face.getBoundingClientRect().left - bounds.left));
      row.style.setProperty('--hand-cast-offset', `${String(offset)}px`);
    };
    const { ResizeObserver: Observer } = globalThis as {
      readonly ResizeObserver?: new (callback: () => void) => {
        observe(target: CastBox): void;
        disconnect(): void;
      };
    };
    measure();
    const observer = Observer === undefined ? undefined : new Observer(measure);
    for (const box of [row, face, controls]) observer?.observe(box);
    hand.addEventListener('scroll', measure, true);
    return () => {
      observer?.disconnect();
      hand.removeEventListener('scroll', measure, true);
    };
  }, [props.coarse]);
  return createElement(
    'div',
    { className: 'mtg-hand-cast', 'data-placement': props.coarse ? 'below' : 'above', ref: dock },
    props.children,
  );
}

interface InlineCastProps {
  readonly cardName: string;
  readonly onCast: () => void;
  readonly onCancel: () => void;
  readonly onBack: (() => void) | null;
  readonly details?: ReactNode;
  readonly inspectKey?: string | undefined;
}

export function InlineCastControls({
  cardName,
  onCast,
  onCancel,
  onBack,
  details,
  inspectKey,
}: InlineCastProps): ReactElement {
  return createElement(
    'div',
    { className: 'mtg-inline-cast', role: 'group', 'aria-label': castLabel(cardName) },
    createElement('span', { className: 'mtg-picker__title' }, cardName),
    details,
    createElement(CastConfirmButton, { cardName, onCast }),
    inspectKey === undefined
      ? null
      : createElement(
          'button',
          {
            type: 'button',
            className: 'mtg-btn',
            'aria-label': castInspectLabel(cardName),
            'data-permanent-key': inspectKey,
            'data-inspect-full': true,
          },
          'Inspect',
        ),
    createElement(
      'button',
      {
        type: 'button',
        className: 'mtg-btn',
        'aria-label': castCancelLabel(cardName),
        onClick: onCancel,
      },
      'Cancel',
    ),
    onBack === null
      ? null
      : createElement(
          'button',
          {
            type: 'button',
            className: 'mtg-btn',
            'aria-label': CAST_BACK_LABEL,
            onClick: onBack,
          },
          '←',
        ),
  );
}

export interface CastPanelInput {
  readonly plan: CastPlan;
  readonly stage: CastStage;
  /** Answers the question on screen and moves to the next one. */
  readonly onPick: (pick: CastPick) => void;
  /** Takes back the last answer, or null at the first question. */
  readonly onBack: (() => void) | null;
  /** Drops the whole cast; nothing has reached the kernel. */
  readonly onCancel: () => void;
  /** Submits the finished cast by its index in the pending enumeration. */
  readonly onChoose: (index: number) => void;
}

export function castPanel(input: CastPanelInput): ReactElement {
  const { plan, stage, onPick, onBack, onCancel, onChoose } = input;
  if (stage.kind === 'pay') {
    return inlineCastControls(
      plan.cardName,
      () => onChoose(stage.option.index),
      onCancel,
      onBack,
      createElement('div', { className: 'mtg-sr-only' }, stepList(stage), paymentLine(plan), ...stage.aims),
      plan.oid,
    );
  }
  return createElement(
    'div',
    {
      className: 'mtg-picker mtg-cast',
      role: 'group',
      'aria-label': castLabel(plan.cardName),
    },
    createElement('span', { className: 'mtg-picker__title' }, plan.cardName),
    stepList(stage),
    stage.kind === 'mode' ? modeBody(stage, onPick) : targetsBody(stage, onPick),
    createElement(
      'div',
      { className: 'mtg-cast__controls' },
      onBack === null
        ? null
        : createElement('button', { type: 'button', className: 'mtg-btn', onClick: onBack }, CAST_BACK_LABEL),
      createElement(
        'button',
        {
          type: 'button',
          className: 'mtg-btn',
          'aria-label': castInspectLabel(plan.cardName),
          'data-permanent-key': plan.oid,
          'data-inspect-full': true,
        },
        'Inspect',
      ),
      createElement(
        'button',
        {
          type: 'button',
          className: 'mtg-btn',
          'aria-label': castCancelLabel(plan.cardName),
          onClick: onCancel,
        },
        'Cancel',
      ),
    ),
  );
}
