/**
 * The stack, as a list of objects rather than a thing to infer from the log.
 *
 * `entries[0]` is the bottom of the stack, matching the kernel's array, and the
 * component reverses it so the first item in the DOM is the one that resolves
 * next. That used to be `column-reverse` in the sheet, which put the right thing
 * at the top of the box for a sighted player and left a screen reader reading
 * the stack bottom-first — the exact opposite of the order it resolves in, on
 * the one surface whose whole job is saying what happens next. Order lives in
 * the markup now and the sheet draws it in the order it is given.
 *
 * Each entry says four things, because each is a question the log answers only
 * by being read backwards: where it is in the resolution order, what it is, whose
 * it is, and what it is aimed at. The head says the rule that governs all of them
 * — the top resolves when both players pass — so the stack is where the rule is
 * written as well as where its state is drawn (`mtg-bz2.4`).
 *
 * # What it is aimed at is drawn as well as said (`mtg-njrp`)
 *
 * "What it is aimed at" was a phrase and nothing else, and a phrase cannot
 * separate two permanents that are called the same thing: two copies of one
 * creature, an equip aimed at one of them, and the same target line under both.
 * Killing the targeted one fizzles the equip and killing the other one does not,
 * so the entry's target line was describing a decision it could not resolve.
 *
 * So the entry carries a **reticle with its own resolution number**, and
 * `../board/Battlefield.ts` puts the same reticle with the same number on the
 * permanent. The number is counted here and nowhere else, because it is this
 * list's own position. It is drawn only when the projection reports a target
 * that is on the battlefield (`StackItem.onBoard`), since a mark pairing with
 * nothing would be worse than none.
 *
 * # The top entry is a control now (`mtg-atq`)
 *
 * The playtester, 2026-08-14: "for cards where I need to 'let it resolve' it should
 * show it go 'onto the stack' and the option to 'resolve' should be clickable
 * there not something I need to scroll down to in a left panel." The move was
 * only ever reachable as a line in the ask column's `Turn` group, which is at the
 * bottom of a list that runs to sixteen options at a busy priority (`mtg-euc`),
 * and the thing it is about is drawn three inches away in this box.
 *
 * **A second door to one index, never a second list.** `onResolve` submits
 * `passIndex(decision)` — the same integer the ask column's own entry submits and
 * the same one the fixed pass and the space key take. That is the rule
 * `../routes/play/rail.ts`'s contract states and `mtg-bz2.14` states for gestures:
 * direct manipulation is added *beside* the enumeration, never instead of it. The
 * move is still in `LEGAL_MOVES_LABEL`, still exactly once, and this button sits
 * outside that group exactly as `../routes/play/pass.ts`'s fixed one already does.
 *
 * Only the top entry carries it, because only the top entry resolves. An entry
 * underneath is waiting, and a button on it would be offering a move that does
 * not exist.
 *
 * **It works for an object with no card.** An activated ability on the stack is
 * an object without a card (CR 113.7a), and `../routes/play/position.ts` draws it
 * as the permanent it was printed on — so the entry is built the same way either
 * way and the control hangs off the entry rather than off the card.
 *
 * # It is a strip on the seam now, and it draws nothing when the stack is empty
 *
 * `mtg-rgc.7`. This was a `Zone` in the side rail, and a zone in that rail is a
 * block whether or not it holds anything: `../styles/board/rail.ts` floors every
 * rail block at 3.25rem so a squeezed one still reads as a place, so an empty
 * stack — which is the state of nearly every decision in a game — cost 52px of
 * the one column the log is trying to grow in. Measured over the whole matrix
 * before the move: the rail was 710.2 / 742.2 / 842.2px at 1024x768 / 1280x800 /
 * 1440x900 and the empty stack's block took 52 of it at every one.
 *
 * So it is drawn where a stack sits on a real table, which is between the two
 * players: `./CombatZone.ts`'s seam. Empty renders
 * `null` rather than an empty box, because a strip that says "stack is empty"
 * over the middle of the board is worse than nothing — the board already says
 * that by having no strip on it.
 *
 * Each entry now draws a full-card thumbnail through the board's renderer,
 * including an ability's source card. The seam reserves the thumbnail height
 * instead of overlaying a card-sized object on the battlefield. Entries remain
 * one row in resolution order, scrolling sideways when they do not fit. The
 * Resolve stays pinned so older entries can scroll fully into view without
 * moving the control out of reach.
 *
 * Where it sits and what guarantees it covers nothing is
 * `../styles/board/stack.ts`, which carries the measurement.
 */
import { createElement, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';
import type { Card as DslCard } from '@mtg/dsl';
import type { CardArt } from '../card/ArtSlot';
import { Card } from '../card/Card';
import type { FaceDownFace } from './Battlefield';
import { markNode } from './Mark';

interface StackItemDetails {
  readonly key: string;
  /** Distinct stack identity when several entries share one inspectable source. */
  readonly instanceKey?: string;
  /** Display name of the controller, not a seat index. */
  readonly controller: string;
  /** Already-resolved description of the chosen targets, e.g. "Bear token". */
  readonly targetLabel?: string;
  /**
   * The chosen mode's own sentence, when the object on the stack is modal
   * (CR 700.2).
   *
   * A field rather than a prefix on `targetLabel`, which is where it used to
   * ride (`mtg-sujc`, and `mtg-7si0` before it, whose lane could not reach this
   * type). They are two facts: the mode says *which spell this is* out of the
   * ones the card offers, and the target says what that spell is pointed at, and
   * a modal spell with a target was printing both as one string. Two fields let
   * the row lay them out separately, shorten them separately, and hand a screen
   * reader two sentences instead of a run-on.
   *
   * The text is `renderEffectList` over exactly the effects the chosen mode
   * resolves, which is the renderer a card's oracle paragraph is built from, so
   * nothing narrower is needed on the DSL side.
   */
  readonly modeLabel?: string;
  /**
   * At least one of those targets is a permanent on the battlefield, so the
   * board is drawing the other half of this entry's mark
   * (`./Battlefield.ts`, `targetedMarks`).
   *
   * A flag rather than the number, because the number is this list's own
   * position and `StackZone` already counts it; a projection that passed one in
   * would be a second derivation of one fact, and the two would disagree the
   * first time an entry resolved. False is the honest state for three different
   * entries and the reticle is drawn for none of them: one aimed at a player,
   * one aimed at another spell on the stack, and one whose targeted permanent
   * has since left the battlefield — a mark pointing at a card nobody can find
   * is worse than no mark, and the entry's own target line still names what it
   * was aimed at.
   */
  readonly onBoard?: boolean;
  /**
   * An ability rather than the card itself (CR 113.7a). Card-backed abilities
   * show their source card; emblem abilities carry only their non-card identity.
   * It also decides what the meta line says, because the source's
   * mana cost is not what the activation was paid with, and printing it there
   * would be the one number on the row that is wrong.
   */
  readonly ability?: boolean;
}

/** A non-card source never borrows a card face or its inspection affordance. */
export type StackItem = StackItemDetails &
  (
    | {
        readonly card: DslCard;
        readonly art?: CardArt | null;
        /** A face-down spell's own card, for its controller only (CR 708.5, issue 354). */
        readonly faceDownCard?: FaceDownFace;
        readonly emblem?: never;
      }
    | {
        readonly card: null;
        readonly emblem: { readonly id: string; readonly name: string };
        readonly ability: true;
        readonly art?: never;
      }
  );

export interface StackZoneProps {
  readonly label?: string;
  readonly entries: readonly StackItem[];
  /**
   * Takes the pass that lets the top of the stack resolve, or absent when the
   * kernel enumerated no pass in this decision.
   *
   * Absent draws no button rather than a disabled one, which is the opposite of
   * what `../routes/play/pass.ts` does and is right for the opposite reason: that
   * button's whole promise is a fixed place, so it has to stay put and say no,
   * and this one is an affordance *on an object* — a stack entry with a dead
   * control on it would be claiming the object is where a move lives when it is
   * not. A replay frame passes nothing and gets the box it always had.
   */
  readonly onResolve?: (() => void) | undefined;
  /**
   * The entries a spell being aimed may be attached to, and the press that
   * attaches one (`mtg-bz2.16`).
   *
   * One object rather than a set beside a handler, for `../board/SeatPod.ts`'s
   * reason: a lit entry with no press and a press with nothing lit are both
   * states nobody wants and neither can be written. Absent — which is every
   * moment no counterspell is being aimed, and every replay frame — leaves the
   * strip exactly what it was.
   *
   * The keys are the strip's own, so nothing here converts an object id;
   * `../routes/play/targeting.ts` does that conversion once, where the candidate
   * list is read.
   */
  readonly aim?: {
    readonly answers: ReadonlySet<string>;
    readonly selected?: ReadonlySet<string> | undefined;
    readonly onAim: (key: string) => void;
  };
  /** Optional targetable stack keys; holds stack open whenever non-empty. */
  readonly targetableKeys?: ReadonlySet<string>;
}

/**
 * What the control on the top entry says.
 *
 * The same words the ask column's own entry for this move carries
 * (`../routes/play/prompt.ts`'s `labelOf` writes `Let it resolve` for a
 * `passPriority` over a non-empty stack), because they are the same move and a
 * player who learns one phrase should not have to learn a second. It is
 * deliberately not `PASS_LABEL`: the fixed button says `Pass` whatever the stack
 * holds, and half of what makes that home fixed is that its word never changes.
 */
export const RESOLVE_LABEL = 'Let it resolve';

/** What the top entry says about itself, and how every test finds it. */
export const RESOLVES_NEXT = 'resolves next';

/** What everything under the top says: it is waiting for the object above it. */
export const WAITING = 'waiting';

export const STACK_NOTE = 'top resolves when both pass';

/**
 * The half of the target mark this entry carries: the same reticle the
 * permanent it is aimed at wears, and the same number.
 *
 * Drawn beside the target line rather than in place of it. The line says *what*
 * the entry is aimed at and the mark says *which one on the table that is*,
 * which are different facts the moment the board holds two permanents the line
 * cannot separate — which is the whole of `mtg-njrp`. The number is this entry's
 * own place in the resolution order, counted once, here.
 */
function targetMark(order: number): ReactElement {
  return markNode({
    key: `targeted-${String(order)}`,
    // The label and no `title`, because `./Mark.ts` prefers the title when both
    // are given and this badge has one sentence to say. It is the mirror of the
    // sentence on the card — each end says the number and where the other end
    // is — so a screen reader that meets either one is told how to find the
    // other.
    label: `Aimed at the permanent marked ${String(order)} on the battlefield`,
    tone: 'neutral',
    glyph: 'reticle',
    badge: String(order),
  });
}

/** `order` counts from the top: 1 is the object that resolves next. */
function entryNode(
  entry: StackItem,
  order: number,
  onResolve: (() => void) | null,
  aim: StackZoneProps['aim'],
): ReactElement {
  // A counterspell being aimed can name this object (`mtg-bz2.16`). The entry
  // itself becomes the control, beside the explicit inspection and Resolve
  // buttons. It takes the tab order while the target slot is open.
  const aimable = aim !== undefined && aim.answers.has(entry.key);
  const aimed = entry.onBoard === true ? [targetMark(order)] : [];
  // The label under the picture: whose it is, then what it is aimed at. The
  // name and the cost are no longer words on this row, because the thumbnail
  // prints both; repeating them beside it would spend the target label's room.
  const meta: readonly ReactNode[] = [
    entry.card === null
      ? createElement(
          'span',
          { key: 'emblem', className: 'mtg-stack__emblem', title: entry.emblem.name },
          entry.emblem.name,
        )
      : null,
    createElement(
      'span',
      { key: 'who', className: 'mtg-stack__who' },
      createElement('span', { className: 'mtg-stack__order' }, `${String(order)}. `),
      entry.card === null
        ? `${entry.controller} · emblem ability`
        : entry.ability === true
          ? `${entry.controller} · ability`
          : entry.controller,
    ),
    ...aimed,
    // The chosen mode, ahead of the target, because it says which spell this
    // is and the target says where that spell points. Both are card-authored,
    // so they are the parts the label shortens when it runs out of room.
    entry.modeLabel === undefined
      ? null
      : createElement('span', { key: 'mode', className: 'mtg-stack__mode' }, entry.modeLabel),
    entry.targetLabel === undefined
      ? null
      : createElement('span', { key: 'target', className: 'mtg-stack__target' }, entry.targetLabel),
    // Spoken, not drawn: the top entry already wears the accent and the only
    // Resolve control, and a word under every thumbnail would take the label's
    // room to repeat that.
    createElement(
      'span',
      { key: 'state', className: 'mtg-stack__state mtg-sr-only' },
      order === 1 ? RESOLVES_NEXT : WAITING,
    ),
  ].filter((part) => part !== null);
  return createElement(
    'li',
    {
      key: entry.instanceKey ?? entry.key,
      className: 'mtg-stack__entry',
      'data-top': order === 1,
      'data-order': order,
      ...(entry.ability === true ? { 'data-ability': true } : {}),
      // Pressable, so the object can be read (`mtg-mis1`). The key is the one
      // every readable card on this table writes, and the play surface's single
      // delegated focus handler turns a press on it into the full face in the
      // rail's Info section (`../routes/play/inspect.ts`). Nothing is threaded
      // through this component: the entry says which object it is and stops.
      ...(entry.card === null ? { 'data-emblem': entry.emblem.id } : { 'data-permanent-key': entry.key }),
      tabIndex: aimable ? 0 : -1,
      ...(aimable && aim !== undefined
        ? {
            role: 'button',
            'data-aimable': true,
            'aria-pressed': aim.selected?.has(entry.key) === true,
            onClick: (): void => {
              aim.onAim(entry.key);
            },
            // Enter and Space, because `role: 'button'` promises both.
            onKeyDown: (event: { key: string; preventDefault: () => void }): void => {
              if (event.key !== 'Enter' && event.key !== ' ') return;
              event.preventDefault();
              aim.onAim(entry.key);
            },
          }
        : {}),
    },
    // The card itself, drawn by the same renderer as the battlefield, with its
    // full face scaled down. For an ability it is the permanent it was printed
    // on (CR 113.7a), which is the only card the object has. A press opens the
    // full face through the same delegated `data-inspect-card` route every
    // other readable card on this table takes.
    entry.card === null
      ? null
      : createElement(
          'button',
          {
            type: 'button',
            className: 'mtg-stack__thumb',
            ...(aimable ? {} : { 'data-inspect-card': true }),
            'aria-label': aimable ? `Target ${entry.card.name}` : `View full card for ${entry.card.name}`,
            title: entry.ability === true ? `Ability of ${entry.card.name}` : entry.card.name,
          },
          createElement(Card, { card: entry.card, art: entry.art ?? null, size: 'full' }),
        ),
    createElement('span', { className: 'mtg-stack__meta' }, ...meta),
    order === 1 && onResolve !== null
      ? createElement(
          'button',
          {
            type: 'button',
            className: 'mtg-btn mtg-stack__resolve',
            'data-variant': 'primary',
            onClick: onResolve,
          },
          RESOLVE_LABEL,
        )
      : null,
  );
}

/**
 * Objects waiting to resolve, or nothing at all.
 *
 * `null` on an empty stack is the load-bearing half of `mtg-rgc.7`: this is the
 * state the table is in for most of a game, so an empty stack costs the board
 * no pixels rather than reserving space for an empty rail block.
 *
 * The count is drawn beside the entries rather than in a head, because the strip
 * is one row: it is the one fact the row itself cannot show when the entries
 * have shrunk to their ellipses.
 */
export function StackZone(props: StackZoneProps): ReactElement | null {
  const [collapsed, setCollapsed] = useState(false);
  const label = props.label ?? 'Stack';
  const top = props.entries.length;
  if (top === 0) return null;
  const onResolve = props.onResolve ?? null;
  const aim = props.aim;
  const hasTargets =
    (aim !== undefined && aim.answers.size > 0) ||
    (props.targetableKeys !== undefined && props.targetableKeys.size > 0);
  const collapsible = top > 1;
  const effectiveCollapsed = collapsible && collapsed && !hasTargets;
  const topEntry = props.entries[top - 1]!;
  const topName = topEntry.card !== null ? topEntry.card.name : topEntry.emblem.name;
  const countText = effectiveCollapsed
    ? `${label} (${String(top)}) · Top: ${topName}`
    : `${label} ${String(top)}`;
  const beneath = top - 1;
  const items = effectiveCollapsed
    ? [entryNode(topEntry, 1, onResolve, aim)]
    : props.entries.map((entry, index) => entryNode(entry, top - index, onResolve, aim)).reverse();
  return createElement(
    'div',
    {
      className: 'mtg-stack-seam',
      role: 'group',
      'aria-label': label,
      'aria-description': STACK_NOTE,
      ...(effectiveCollapsed ? { 'data-collapsed': 'true' } : {}),
    },
    collapsible
      ? createElement(
          'div',
          { key: 'head', className: 'mtg-stack-seam__head' },
          createElement('span', { key: 'count', className: 'mtg-stack-seam__count' }, countText),
          createElement(
            'button',
            {
              key: 'toggle',
              type: 'button',
              className: 'mtg-btn mtg-stack-seam__toggle',
              'aria-expanded': !effectiveCollapsed,
              'aria-label': hasTargets
                ? 'Collapse stack unavailable while targeting stack objects'
                : effectiveCollapsed
                  ? `Expand stack; show all ${String(top)}`
                  : `Hide ${String(beneath)} beneath; collapse stack`,
              disabled: hasTargets,
              onClick: (): void => setCollapsed((current) => !current),
            },
            effectiveCollapsed ? `Show all ${String(top)}` : `Hide ${String(beneath)} beneath`,
          ),
        )
      : createElement('span', { key: 'count', className: 'mtg-stack-seam__count' }, countText),
    createElement('ol', { key: 'stack', className: 'mtg-stack' }, ...items),
  );
}
