/**
 * The turn indicator, and the auto-pass settings a phase bar has no room for.
 *
 * The playtester, 2026-08-13 (`mtg-6ce`): "I would rather have the stops be settable
 * in the same place where in the upper left the current turn and phase is so you
 * can click it to expand and alternately set and remove stops and collapsing it
 * just shows the current turn and phase." That is still the arrangement — one
 * control with two states, the badge collapsed and the panel expanded, anchored
 * under the badge and drawn over the board — and `mtg-bz2.1` moved the stops
 * themselves out of it. The two `role="group"` rows of eleven `aria-pressed`
 * step toggles are gone; `PhaseBar.ts` draws them as one row on the strip, where
 * they are readable without opening anything.
 *
 * **What is left here is what a bar cannot carry.** Full control is a switch
 * over the whole stop set rather than a state of any node; "Only my stops" says
 * whether the set is authoritative or only additive; a yield is a run of passes
 * to a named boundary and belongs to no step at all. Each is a sentence about
 * the settings, and a bar is a row of nodes.
 *
 * **A stop says where to offer the player their plays, which is why the hint
 * says so out loud.** Since `mtg-hmy` a stop does not fire at a priority the
 * kernel enumerated nothing but the pass and the mana abilities at — a prompt
 * there is a page to dismiss rather than a decision to make, and the default
 * stops were spending about half of every game's questions on them. A player who
 * ticks a node and then sees no prompt at it has to be able to read why on this
 * panel; full control is the switch that asks everywhere regardless.
 *
 * **Every control here says which priorities to ask about, never which play to
 * make.** No button on this panel can cast, attack or block, which is what lets
 * it sit over the board without competing with the enumeration: the buttons in
 * the rail are the game, and these are the interface to it. The one thing they
 * do take is the pass — "do not ask me here" and "pass here" are the same
 * sentence — and the kernel writes every one of those into the game's own record
 * as the choice it is.
 *
 * The panel also prints the mark legend, because the bar's four shapes are
 * shapes: they carry their meaning as words in each node's accessible name, and
 * a sighted player who has never been told what a filled diamond means needs
 * somewhere on this surface that says so.
 *
 * Whether it is open is view state and lives in this component, deliberately. It
 * is not in the session, so it is not in the recorded choice log and not in the
 * seed, and two runs of one game can be folded differently without diverging by
 * a byte.
 *
 * **Four ways out, because `mtg-5jl` found that two of them were unreachable.**
 * The panel is drawn over the mat it describes, and in a browser on 2026-08-13
 * it spent thirty clicks covering the opponent's life total and zone counts. The
 * badge has always been a toggle and Escape has always been caught — but the
 * badge reads as a status label, and the Escape handler was on this element,
 * which the ring leaves the moment the player clicks the board. So the panel now
 * carries a labeled close control the eye can find, and `dismiss.ts` binds
 * Escape and the outside press on the document, where neither depends on what
 * holds the focus ring. Every exit but the outside press hands the ring back to
 * the badge, which is the control the panel came out of and the one place a
 * player can predict finding it.
 */
import { createElement, useLayoutEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import type { AutoPassSettings, YieldBoundary } from '@mtg/kernel';
import { YIELDS } from './yields';
import type { TriggerYield } from './trigger-yields';
import { withFullControl, withPassUnstopped } from '@mtg/kernel';
import { useDismissable } from './dismiss';
import { asContainer, asFocusable } from './focus';
import type { ContainerNode, FocusableNode } from './focus';
import { MARK_LEGEND } from './stops';
import { HAND_ORDER_WORDS, nextHandOrder } from './hand-order';
import type { HandOrder } from './hand-order';
import { StopHelp } from './stop-help';
import type { IgnoredCard } from './ignored-cards';
import { ReadPaceControl } from './read-pace';
import type { ReadPacePreference } from './read-pace';

export interface TurnStopsProps {
  /**
   * The turn and whose it is, and nothing else: `describeTurn`'s `Turn 7: You`.
   *
   * It used to be `describeStep`'s whole sentence, step included, and
   * `mtg-rgc.2` took the step out of it. Magic Online's own label is
   * `Turn 18: BswizzM…` for a reason that is now true here too: the bar beside
   * this badge names all thirteen steps and boxes the one the game is in, so a
   * step word in the badge is the same fact drawn twice, in the widest thing on
   * the strip, on the axis the bar is short of. The step is still in this
   * control's accessible name, through `detail`.
   */
  readonly label: string;
  /**
   * The rest of the spoken name — the step, in the board header's own words.
   *
   * Split from `label` rather than folded into it because they answer to
   * different constraints: the visible half is clipped to fit a strip, and the
   * spoken half must not be. WCAG 2.5.3 is satisfied by `label` leading the
   * name, which it does.
   */
  readonly detail: string;
  readonly settings: AutoPassSettings;
  readonly onChange: (next: AutoPassSettings) => void;
  /** Absent, or false, when no priority is pending and a yield would do nothing. */
  readonly canYield?: boolean | undefined;
  /** Absent when this backend cannot express a yield boundary exactly. */
  readonly onYield?: ((boundary: YieldBoundary) => void) | undefined;
  /**
   * The optional triggers whose answer the player has settled, and the way to
   * unsettle one.
   *
   * They are listed here because this is the panel that holds the settings a
   * bar cannot carry, and a per-ability yield is exactly that: it belongs to no
   * step, it is set somewhere else entirely (`../play/rail.ts`'s prompt), and
   * the place it is set stops being drawn the moment it takes effect. Left off
   * this panel, the only way back would be to restart the game.
   *
   * Absent, or empty, draws nothing at all rather than an empty list with a
   * heading: a player who has settled no answers has no such setting, and a
   * heading over nothing is a control that reads as broken.
   */
  readonly triggerYields?: readonly TriggerYield[] | undefined;
  readonly onClearTriggerYield?: ((key: string) => void) | undefined;
  /**
   * The order the viewer's hand is drawn in (issue 332), and how to change it.
   *
   * Here, in the panel, rather than on the bar: a third control on the bar's
   * own row cost the 1024x768 table the 2px that clipped the near seat's mana
   * tiles (`spells-row-floor.browser.test.ts`), and this panel is drawn over
   * the table and costs it nothing. It is a view preference
   * (`./hand-order.ts`), so absent draws no button.
   */
  readonly handOrder?: HandOrder | undefined;
  readonly onHandOrder?: ((next: HandOrder) => void) | undefined;
  /**
   * The cards ignored for stops (issue 333), listed with the way back for the
   * reason the trigger yields are: the card's own control is in the rail's
   * INFO section, which shows one card at a time.
   */
  readonly ignoredCards?: readonly IgnoredCard[] | undefined;
  readonly onClearIgnoredCard?: ((key: string) => void) | undefined;
  readonly readPace?: ReadPacePreference | undefined;
}

/** The accessible name of the panel the indicator expands into. */
export const TURN_STOPS_LABEL = 'Auto-pass';

/**
 * The control that makes the stop set subtract as well as add.
 *
 * Pressed, a priority no stop names is passed for you however many plays are
 * legal in it, which is what a player who has set two nodes on the bar means by
 * setting two nodes. Released, the set can only add questions and every other
 * priority is asked about — the conservative mode, and the one whose recordings
 * match a full-control player's exactly.
 *
 * A button beside full control rather than a third state of it, because the two
 * answer different questions and a player changes them at different times: full
 * control is reached for mid-game and this is set once and lived with.
 */
export const ONLY_STOPS_LABEL = 'Only my stops';

/** The accessible name of the legend that says what the bar's marks mean. */
export const STOP_LEGEND_LABEL = 'What the phase bar marks mean';

/** The accessible name of the list of settled optional-trigger answers. */
export const TRIGGER_YIELDS_LABEL = 'Ability yields';

/** The accessible name of the list of cards ignored for stops. */
export const IGNORED_CARDS_LABEL = 'Ignored for stops';

/** The clear button's name on one ignored card's row. */
export function clearIgnoredCardLabel(card: IgnoredCard): string {
  return `Stop ignoring ${card.label}`;
}

/** What the button on each row says, so one string finds it from either side. */
export function clearTriggerYieldLabel(yielded: TriggerYield): string {
  return `Ask again about ${yielded.label}`;
}

/** How a settled answer reads on the panel: the ability, and which way. */
export function triggerYieldRowText(yielded: TriggerYield): string {
  return `${yielded.accept ? 'Always take' : 'Always decline'} ${yielded.label}`;
}

/**
 * The close control's name, which contains the word it draws.
 *
 * A visible `Close` and a spoken name that says what is being closed, the same
 * prefixing the badge takes below: a control whose accessible name does not
 * contain its visible label is one a speech user cannot ask for by what they can
 * see.
 */
export const TURN_STOPS_CLOSE_LABEL = 'Close auto-pass settings';

/** The hand-order control's accessible name (issue 332). */
export const HAND_ORDER_CONTROL_LABEL = 'Hand order';

/**
 * What `aria-controls` points at.
 *
 * One id rather than a generated one because one table is drawn at a time: the
 * handoff card replaces the whole view when the seat being asked changes, and a
 * finished game draws no second indicator.
 */
const PANEL_ID = 'mtg-turn-stops';

/**
 * Every mark on the bar and what it means, in the node's own top-to-bottom
 * order.
 *
 * `mtg-rgc.2` turned four glyphs in one slot into two rows of triangles plus a
 * pause mark, so this legend is a picture of a node rather than a list of a
 * control's positions: where a mark sits is now half of what it says, and the
 * words here say the position out loud. `stops.ts` writes the table; this draws
 * it, so the legend cannot come to describe a bar that is not on screen.
 *
 * A named list rather than a paragraph, so the pairings are structure a screen
 * reader can walk rather than punctuation it has to parse. A list is what
 * carries a name here: ARIA allows one on `ul` and forbids one on a generic
 * element, which is what a `dl` is in several mappings. The mark is
 * `aria-hidden` in each row for the reason it is hidden on the bar: the words
 * beside it are the whole of what it says.
 */
function legend(): ReactElement {
  return createElement(
    'ul',
    { className: 'mtg-turnstops__legend', 'aria-label': STOP_LEGEND_LABEL },
    ...MARK_LEGEND.map((entry) =>
      createElement(
        'li',
        { key: entry.key, className: 'mtg-turnstops__legend-row', 'data-mark': entry.key },
        createElement('span', { className: 'mtg-turnstops__legend-mark', 'aria-hidden': true }, entry.mark),
        entry.meaning,
      ),
    ),
  );
}

/**
 * The settled optional-trigger answers, each with the way out of it.
 *
 * A list for the reason the legend is one: these are pairings a screen reader
 * should be able to walk, and each row is a fact plus the control that undoes
 * it. The row's words are outside the button, so the button's own name has to
 * carry the ability too — `clearTriggerYieldLabel` writes both halves of that
 * sentence in one place.
 */
function triggerYieldList(yields: readonly TriggerYield[], onClear: (key: string) => void): ReactElement {
  return createElement(
    'ul',
    { className: 'mtg-turnstops__yields', 'aria-label': TRIGGER_YIELDS_LABEL },
    ...yields.map((yielded) =>
      createElement(
        'li',
        { key: yielded.key, className: 'mtg-turnstops__yield-row' },
        createElement('span', { className: 'mtg-turnstops__yield-name' }, triggerYieldRowText(yielded)),
        createElement(
          'button',
          {
            type: 'button',
            className: 'mtg-btn',
            'aria-label': clearTriggerYieldLabel(yielded),
            onClick: (): void => {
              onClear(yielded.key);
            },
          },
          'Ask again',
        ),
      ),
    ),
  );
}

/** The ignored cards, each with the way back; the same shape as the yields. */
function ignoredCardList(cards: readonly IgnoredCard[], onClear: (key: string) => void): ReactElement {
  return createElement(
    'ul',
    { className: 'mtg-turnstops__yields', 'aria-label': IGNORED_CARDS_LABEL },
    ...cards.map((card) =>
      createElement(
        'li',
        { key: card.key, className: 'mtg-turnstops__yield-row' },
        createElement('span', { className: 'mtg-turnstops__yield-name' }, `Ignored: ${card.label}`),
        createElement(
          'button',
          {
            type: 'button',
            className: 'mtg-btn',
            'aria-label': clearIgnoredCardLabel(card),
            onClick: (): void => {
              onClear(card.key);
            },
          },
          'Stop ignoring',
        ),
      ),
    ),
  );
}

/**
 * The expanded panel, exported so a browser can measure it.
 *
 * Whether it is open is React state that nothing outside this component can
 * set, and what the panel covers is a geometric claim jsdom cannot check because
 * jsdom performs no layout. `../../../tools/turn-stops-panel.ts` renders the
 * shipped toolbar, drops *this* function's markup into it and reads the boxes,
 * which is the same substitution `tools/cast-panel.ts` makes to measure a panel
 * it cannot click open. The alternative was a tool that wrote the panel's markup
 * itself, and a second opinion about what this panel is made of is worth less
 * than an export.
 */
export function turnStopsPanel(
  props: TurnStopsProps,
  onClose: () => void,
  availableHeight?: number,
): ReactElement {
  const { settings } = props;
  const fullControl = !settings.enabled;
  return createElement(
    'div',
    {
      id: PANEL_ID,
      className: 'mtg-turnstops__panel',
      role: 'group',
      'aria-label': TURN_STOPS_LABEL,
      style: {
        transitionProperty: 'none',
        ...(availableHeight === undefined ? {} : { maxHeight: `min(60dvh, ${availableHeight}px)` }),
      },
    },
    // First, and drawn at the top right, because a control that dismisses the
    // thing you are looking at is looked for before the thing is read.
    createElement(
      'button',
      {
        type: 'button',
        className: 'mtg-turnstops__close',
        'aria-label': TURN_STOPS_CLOSE_LABEL,
        onClick: onClose,
      },
      'Close',
    ),
    props.readPace === undefined ? null : createElement(ReadPaceControl, props.readPace),
    createElement(
      'div',
      { className: 'mtg-turnstops__row' },
      createElement(
        'button',
        {
          type: 'button',
          className: 'mtg-btn',
          'aria-pressed': fullControl,
          onClick: () => {
            props.onChange(withFullControl(settings, !fullControl));
          },
        },
        'Full control',
      ),
      createElement(
        'button',
        {
          type: 'button',
          className: 'mtg-btn',
          'aria-pressed': settings.passUnstopped,
          onClick: () => {
            props.onChange(withPassUnstopped(settings, !settings.passUnstopped));
          },
        },
        ONLY_STOPS_LABEL,
      ),
      ...(props.onYield === undefined
        ? []
        : YIELDS.map((yielded) =>
            createElement(
              'button',
              {
                key: yielded.boundary,
                type: 'button',
                className: 'mtg-btn',
                disabled: !props.canYield,
                onClick: () => {
                  props.onYield?.(yielded.boundary);
                },
              },
              yielded.label,
            ),
          )),
    ),
    ...(props.handOrder === undefined || props.onHandOrder === undefined
      ? []
      : [handOrderRow(props.handOrder, props.onHandOrder)]),
    ...(props.triggerYields === undefined ||
    props.triggerYields.length === 0 ||
    props.onClearTriggerYield === undefined
      ? []
      : [triggerYieldList(props.triggerYields, props.onClearTriggerYield)]),
    ...(props.ignoredCards === undefined ||
    props.ignoredCards.length === 0 ||
    props.onClearIgnoredCard === undefined
      ? []
      : [ignoredCardList(props.ignoredCards, props.onClearIgnoredCard)]),
    createElement(
      'p',
      { className: 'mtg-turnstops__hint' },
      `Space or Enter takes the pass, and continues a combat pause. Press a phase on the bar to cycle its stop. A stop asks only where you have a play to make; full control asks everywhere. Only my stops passes everything the bar does not name.${props.onYield === undefined ? '' : ' A yield stops early for anything the other seat casts that you could answer.'} Watch, at the end of the bar, is the pause itself: it shows combat and deaths. Card read time holds bot spells and abilities on the stack before an automatic pass; Until Continue waits for your tap or key. It never answers a game choice. It is not a stop and no step holds it. Always take and Always decline, on an optional trigger, settle the answer for that ability for the rest of the game; the ones you have settled are listed here.${props.onClearIgnoredCard === undefined ? '' : ' I on a focused permanent, or Ignore for stops in its card info, keeps its abilities from holding a stop; the card stays playable.'}`,
    ),
    // Keyed: the lists above come and go, and an unkeyed help would remount
    // and close the moment one of them did.
    createElement(StopHelp, { key: 'stop-help', settings }),
    legend(),
  );
}

/** One button that cycles Manual, Color and Mana value, the way the pace control cycles. */
function handOrderRow(order: HandOrder, onHandOrder: (next: HandOrder) => void): ReactElement {
  return createElement(
    'div',
    { className: 'mtg-turnstops__row' },
    createElement(
      'button',
      {
        type: 'button',
        className: 'mtg-btn',
        'aria-label': HAND_ORDER_CONTROL_LABEL,
        'aria-description': `Your hand is in ${HAND_ORDER_WORDS[order].toLowerCase()} order. Press to change it. In manual order, drag a card or press Shift with an arrow key to move it.`,
        'data-order': order,
        onClick: () => {
          onHandOrder(nextHandOrder(order));
        },
      },
      `Hand order: ${HAND_ORDER_WORDS[order]}`,
    ),
  );
}

export function TurnStops(props: TurnStopsProps): ReactElement {
  const [open, setOpen] = useState(false);
  const [availableHeight, setAvailableHeight] = useState<number | undefined>(undefined);
  // The badge, caught while it is drawn, so every exit but the outside press can
  // hand the ring back to it. A ref rather than `focusedNode()` at opening time:
  // the panel is now dismissed from presses that never touched the badge, and
  // "wherever the ring happened to be" is not a place a player can predict.
  const badge = useRef<FocusableNode | null>(null);
  const root = useRef<ContainerNode | null>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const host = globalThis as {
      readonly requestAnimationFrame?: (callback: () => void) => number;
      readonly cancelAnimationFrame?: (frame: number) => void;
    };
    let frame: number | undefined;
    const measure = (): void => {
      const node = root.current as {
        readonly getBoundingClientRect?: () => { readonly top: number };
        readonly closest?: (selector: string) => {
          readonly getBoundingClientRect?: () => { readonly top: number };
        } | null;
      } | null;
      const top = node?.getBoundingClientRect?.().top;
      const boundary = Math.max(0, node?.closest?.('.mtg-shell__main')?.getBoundingClientRect?.().top ?? 0);
      if (top !== undefined && top > 0) setAvailableHeight(Math.max(0, top - boundary - 16));
      frame = host.requestAnimationFrame?.(measure);
    };
    measure();
    return () => {
      if (frame !== undefined) host.cancelAnimationFrame?.(frame);
    };
  }, [open]);

  function close(returnRing: boolean): void {
    setOpen(false);
    if (returnRing) badge.current?.focus();
  }

  useDismissable({
    open,
    within: (): ContainerNode | null => root.current,
    onDismiss: (via): void => {
      close(via === 'escape');
    },
  });

  return createElement(
    'div',
    {
      className: 'mtg-turnstops',
      'data-open': open,
      ref: (node: unknown): void => {
        root.current = asContainer(node);
      },
    },
    createElement(
      'button',
      {
        type: 'button',
        className: 'mtg-badge mtg-turnstops__head',
        'aria-expanded': open,
        'aria-controls': PANEL_ID,
        // The visible text leads the accessible name, which then adds the two
        // things the eye gets from somewhere else: the step, which the bar
        // beside this badge draws, and what the marker means — this badge opens
        // the stops. Prefixed rather than replaced, so the name still contains
        // the visible label even when the strip has clipped it to fit.
        'aria-label': `${props.label}, ${props.detail}, auto-pass settings`,
        ref: (node: unknown): void => {
          badge.current = asFocusable(node);
        },
        onClick: () => {
          setOpen(!open);
        },
      },
      // Wrapped so the clipping under width pressure lands on the words and not
      // on the disclosure marker, which the sheet draws as an `::after` on the
      // button itself.
      createElement('span', { className: 'mtg-turnstops__label' }, props.label),
    ),
    open
      ? turnStopsPanel(
          props,
          (): void => {
            close(true);
          },
          availableHeight,
        )
      : null,
  );
}
