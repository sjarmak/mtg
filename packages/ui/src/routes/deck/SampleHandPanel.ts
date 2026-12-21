/**
 * The builders' sample hand: a closed disclosure in the deck pane that deals
 * seven from the build on screen, on the play or on the draw, with a London
 * mulligan, and says what the kept hand can cast.
 *
 * Closed by default and inside the deck pane's `above` slot, so it costs the
 * panes one row until somebody opens it: the builder's budget is its two
 * panes, and a test hand is a question asked now and then, not a fact that
 * belongs on screen all the time. Closed means unmounted, not hidden: a
 * `<details>` keeps its content in the document, and seven hidden card faces
 * in the deck pane are seven faces every count and measurement of that pane
 * reads, and seven redrawn on every edit nobody is looking at. `./sample-hand.ts` holds every rule and this
 * file only draws them.
 *
 * Generic over the card, because the three builders hold two kinds: a DSL card
 * in the kernel builders and a printed copy in the physical one. The host says
 * how a card is drawn and how a hand of them is read; a host with no reading
 * (`readHand` absent) gets the hand without the sentence rather than a guess.
 */
import { createElement, useEffect, useRef, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { plural } from '../../copy';
import { useDismissable } from '../play/dismiss';
import type { ContainerNode } from '../play/focus';
import { HAND_SIZE, castingLine, dealSample, firstHandSeed, nextHandSeed } from './sample-hand';
import type { CastabilityReading } from './sample-hand';

export const SAMPLE_HAND_LABEL = 'Sample hand';
export const SAMPLE_HAND_CARDS_LABEL = 'Cards in the sample hand';
export const HAND_SEED_LABEL = 'Hand seed';
export const NEW_HAND_LABEL = 'New hand';
export const MULLIGAN_LABEL = 'Mulligan';
export const ON_THE_PLAY_LABEL = 'On the play';
export const ON_THE_DRAW_LABEL = 'On the draw';
export const FIRST_DRAW_LABEL = 'First draw';
export const SHORT_DECK_HAND_NOTE = 'Add at least seven cards to deal a hand.';

export function bottomPrompt(owed: number, chosen: number): string {
  return `Mulligan to ${String(HAND_SIZE - owed)}: choose ${plural(owed, 'card')} to put on the bottom (${String(chosen)} chosen).`;
}

export function bottomCardLabel(name: string, bottom: boolean): string {
  return bottom ? `${name}, going to the bottom. Keep it instead` : `Put ${name} on the bottom`;
}

export interface SampleHandCardOptions {
  readonly key: string;
  /** Marked for the bottom of the library. */
  readonly selected: boolean;
}

export interface SampleHandOpenRequest {
  readonly seed: string;
  readonly onThePlay: boolean;
  readonly nonce: number;
}

export interface SampleHandPanelProps<CardType> {
  /** The whole build, basics included, in any stable order. */
  readonly cards: readonly CardType[];
  /** The builder's own seed; the first hand is dealt from a seed derived from it. */
  readonly seed: string;
  readonly nameOf: (card: CardType) => string;
  readonly renderCard: (card: CardType, options: SampleHandCardOptions) => ReactNode;
  readonly readHand?: (cards: readonly CardType[]) => CastabilityReading;
  /** Opens the panel on a quoted matched seed (e.g. from the swap comparator). */
  readonly openRequest?: SampleHandOpenRequest | null;
}

interface HandState {
  readonly seed: string;
  readonly mulligans: number;
  /** Hand positions marked for the bottom, and the build they were marked against. */
  readonly bottom: readonly number[];
  readonly build: string;
}

function toggleButton(label: string, pressed: boolean, onPress: () => void): ReactElement {
  return createElement(
    'button',
    { type: 'button', className: 'mtg-btn', 'aria-pressed': pressed, onClick: onPress },
    label,
  );
}

export function SampleHandPanel<CardType>(props: SampleHandPanelProps<CardType>): ReactElement {
  const build = props.cards.map(props.nameOf).join('\n');
  const [state, setState] = useState<HandState>(() => ({
    seed: firstHandSeed(props.seed),
    mulligans: 0,
    bottom: [],
    build,
  }));
  const [onThePlay, setOnThePlay] = useState(true);
  const [open, setOpen] = useState(false);
  const lastRequestNonce = useRef<number | null>(null);
  const openRequest = props.openRequest;
  useEffect(() => {
    if (openRequest === null || openRequest === undefined) return;
    if (lastRequestNonce.current === openRequest.nonce) return;
    lastRequestNonce.current = openRequest.nonce;
    setOpen(true);
    setOnThePlay(openRequest.onThePlay);
    setState({ seed: openRequest.seed, mulligans: 0, bottom: [], build });
  }, [openRequest, build]);
  const rootRef = useRef<ContainerNode | null>(null);
  const sheetRef = useRef<ContainerNode | null>(null);
  useDismissable({
    open,
    within: (): ContainerNode | null =>
      ({
        contains: (target: unknown): boolean =>
          rootRef.current?.contains(target) === true || sheetRef.current?.contains(target) === true,
      }) as ContainerNode,
    onDismiss: (): void => setOpen(false),
  });
  const toggle = createElement(
    'button',
    {
      type: 'button',
      className: 'mtg-sample__summary',
      'aria-expanded': open,
      onClick: (): void => setOpen((was) => !was),
    },
    SAMPLE_HAND_LABEL,
  );
  if (!open) return createElement('div', { ref: rootRef, className: 'mtg-sample' }, toggle);
  // A pick made against another build names a different card now, so it lapses.
  const bottom = state.build === build ? state.bottom : [];
  const deal = (next: Pick<HandState, 'seed' | 'mulligans'>): void =>
    setState({ ...next, bottom: [], build });
  const short = props.cards.length < HAND_SIZE;
  const { hand, draw } = dealSample(props.cards.length, state.seed, state.mulligans);
  const cardAt = (position: number): CardType => {
    const card = props.cards[position];
    if (card === undefined) throw new Error(`sample hand has no card at position ${String(position)}`);
    return card;
  };
  const owed = state.mulligans;
  const complete = bottom.length === owed;
  const kept = hand.filter((_position, slot) => !bottom.includes(slot)).map(cardAt);
  const choose = (slot: number): void =>
    setState((current) => {
      const marked = current.build === build ? current.bottom : [];
      if (marked.includes(slot)) return { ...current, build, bottom: marked.filter((at) => at !== slot) };
      if (marked.length >= current.mulligans) return current;
      return { ...current, build, bottom: [...marked, slot] };
    });
  const reading = props.readHand === undefined || !complete ? null : props.readHand(kept);
  const controls = createElement(
    'div',
    { className: 'mtg-toolbar mtg-sample__controls' },
    toggleButton(ON_THE_PLAY_LABEL, onThePlay, () => setOnThePlay(true)),
    toggleButton(ON_THE_DRAW_LABEL, !onThePlay, () => setOnThePlay(false)),
    createElement(
      'label',
      { className: 'mtg-field mtg-sample__seed' },
      createElement('span', { className: 'mtg-field__label' }, HAND_SEED_LABEL),
      createElement('input', {
        className: 'mtg-input',
        value: state.seed,
        spellCheck: false,
        onChange: (event: { readonly target: { readonly value: string } }): void =>
          deal({ seed: event.target.value, mulligans: 0 }),
      }),
    ),
    createElement(
      'button',
      {
        type: 'button',
        className: 'mtg-btn',
        disabled: short || owed >= HAND_SIZE,
        onClick: (): void => deal({ seed: state.seed, mulligans: owed + 1 }),
      },
      MULLIGAN_LABEL,
    ),
    createElement(
      'button',
      {
        type: 'button',
        className: 'mtg-btn',
        disabled: short,
        onClick: (): void => deal({ seed: nextHandSeed(state.seed), mulligans: 0 }),
      },
      NEW_HAND_LABEL,
    ),
    createElement(
      'button',
      {
        type: 'button',
        className: 'mtg-btn mtg-sample__close',
        'aria-label': 'Close sample hand',
        onClick: (): void => setOpen(false),
      },
      'Done',
    ),
  );
  const body = short
    ? createElement('p', { className: 'mtg-prompt__explain' }, SHORT_DECK_HAND_NOTE)
    : createElement(
        'div',
        { className: 'mtg-sample__body' },
        owed === 0
          ? null
          : createElement('p', { className: 'mtg-sample__prompt' }, bottomPrompt(owed, bottom.length)),
        createElement(
          'ul',
          { className: 'mtg-sample__hand', role: 'list', 'aria-label': SAMPLE_HAND_CARDS_LABEL },
          ...hand.map((position, slot) => {
            const marked = bottom.includes(slot);
            const card = cardAt(position);
            const face = props.renderCard(card, { key: `card-${String(position)}`, selected: marked });
            return createElement(
              'li',
              {
                key: `${String(slot)}-${String(position)}`,
                className: 'mtg-sample__card',
                'data-bottom': marked,
              },
              owed === 0
                ? face
                : createElement(
                    'button',
                    {
                      type: 'button',
                      className: 'mtg-sample__choose',
                      'aria-pressed': marked,
                      'aria-label': bottomCardLabel(props.nameOf(card), marked),
                      onClick: (): void => choose(slot),
                    },
                    face,
                  ),
            );
          }),
        ),
        reading === null
          ? null
          : createElement(
              'p',
              { className: 'mtg-sample__reading', 'data-castable': reading.castable },
              castingLine(reading),
            ),
        onThePlay || draw === null
          ? null
          : createElement(
              'div',
              { className: 'mtg-sample__draw', role: 'group', 'aria-label': FIRST_DRAW_LABEL },
              createElement('span', { className: 'mtg-field__label' }, FIRST_DRAW_LABEL),
              props.renderCard(cardAt(draw), { key: `draw-${String(draw)}`, selected: false }),
            ),
      );
  const host = (globalThis as { readonly document?: { readonly body?: unknown } }).document?.body;
  const bodyHost =
    typeof host === 'object' && host !== null ? (host as Parameters<typeof createPortal>[1]) : null;
  const sheet = createElement(
    'div',
    {
      ref: (node: unknown): void => {
        sheetRef.current = node as ContainerNode | null;
      },
      className: 'mtg-sample mtg-sample-portal__sheet',
      'data-open': true,
    },
    controls,
    body,
  );
  return createElement(
    'div',
    { ref: rootRef, className: 'mtg-sample', 'data-open': true },
    toggle,
    bodyHost !== null
      ? createPortal(
          createElement(
            'div',
            {
              className: 'mtg-sample-portal',
              role: 'dialog',
              'aria-label': SAMPLE_HAND_LABEL,
            },
            sheet,
          ),
          bodyHost,
        )
      : sheet,
  );
}
