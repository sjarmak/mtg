/**
 * The drafted pool under the pack, split into the main deck and the sideboard,
 * and the control beside the Pick button that says where the next pick goes.
 *
 * Issue 343. Split out of `./DraftPack.ts`, which owns the screen; this file
 * owns what the pool draws and what a pick is told to do. The record behind
 * the split is `./pick-split.ts`.
 */
import { createElement } from 'react';
import type { ReactElement } from 'react';
import { groupMembers } from '../deck/grouping';
import type { Group, Grouping, GroupingFacts } from '../deck/grouping';
import { StripColumns } from '../deck/StripColumns';
import { DRAFT_STACK_BOX } from '../deck/strips';
import type { Strip } from '../deck/strips';
import type { DraftCardPresentation } from './DraftPack';
import type { PickDestination } from './pick-split';

/** The pool's heading, and the name its columns are announced under. */
export const POOL_SECTION = 'Pool';

/** The sideboard column's head, and the word the destination control uses. */
export const SIDEBOARD_LABEL = 'Sideboard';
export const DECK_LABEL = 'Deck';
/** The accessible name of the destination control beside the Pick button. */
export const PICK_DESTINATION_LABEL = 'Pick into';
export const MOVE_TO_SIDEBOARD_LABEL = 'Move to sideboard';
export const MOVE_TO_DECK_LABEL = 'Move to deck';

/** The pool head: how the picks split, said in the words MTGO's panes use. */
export function splitCountLabel(deck: number, sideboard: number): string {
  return `${String(deck)} in deck · ${String(sideboard)} in sideboard`;
}

/**
 * Where the next pick goes, beside the button that takes it (issue 343).
 *
 * Two pressed-state buttons, `../deck/view-mode.ts`'s shape and for its
 * reason: two answers shown at once, one press to change. The commit button
 * stays the first button in the foot, because it is the one a keyboard and
 * every rig reaches for.
 */
export function destinationControl(
  destination: PickDestination,
  onChange: (next: PickDestination) => void,
): ReactElement {
  return createElement(
    'div',
    { className: 'mtg-draft__dest', role: 'group', 'aria-label': PICK_DESTINATION_LABEL },
    ...(['deck', 'sideboard'] as const).map((choice) =>
      createElement(
        'button',
        {
          key: choice,
          type: 'button',
          className: 'mtg-btn',
          'aria-pressed': destination === choice,
          onClick: (): void => onChange(choice),
        },
        choice === 'deck' ? DECK_LABEL : SIDEBOARD_LABEL,
      ),
    ),
  );
}

/**
 * One card in the pool, carried with the pick that took it.
 *
 * By position, for `Selection`'s reason one level up: a drafted pool holds two
 * copies of a common as two picks, and keying a strip by the card's id would
 * give the two of them one key — so a click on the second would outline the
 * first, and `../deck/strips.ts`'s per-copy strip would collapse back into the `2x`
 * badge it exists to replace.
 */
export interface PoolPick<CardType> {
  readonly card: CardType;
  readonly index: number;
}

/** How a pick is keyed, spelled once so the drawing and the outline agree. */
function poolPickKey<CardType>(pick: PoolPick<CardType>, keyOf: (card: CardType) => string): string {
  return `${String(pick.index)}/${keyOf(pick.card)}`;
}

/**
 * The `Strip.key` of a drafted card, which is its pick key and its copy number.
 *
 * `../deck/strips.ts` builds that string, and every pick is one copy of itself,
 * so the copy is always 1. Stated here rather than reached for, because the
 * outline is drawn from it and a key that does not match outlines nothing.
 */
export function poolStripKey<CardType>(
  pool: readonly CardType[],
  index: number,
  keyOf: (card: CardType) => string,
): string | null {
  const card = pool[index];
  return card === undefined ? null : `${poolPickKey({ card, index }, keyOf)}#1`;
}

/**
 * The pool under the pack, in the deck editor's own count-headed strip columns.
 *
 * `mtg-3apk`, and the reason `../deck/strips.ts` fixed the box height rather than
 * letting a column grow: this is the pane that actually reaches the pitch
 * floor. A pack is 45 picks deep by the end of a draft and the pack above it
 * may not walk down the page between pick 1 and pick 45, so the region is the
 * same height at both and the strips tighten inside it.
 *
 * Every pick is its own member with one copy, so a column is one strip per card
 * and the count above it counts cards either way — the invariant
 * `../deck/columns.ts` establishes holds here without the pane having to state
 * a copy count it does not have.
 */
export function poolColumns<CardType>(props: {
  readonly pool: readonly CardType[];
  readonly poolFoils?: readonly boolean[] | null;
  readonly sideboard: ReadonlySet<number>;
  readonly grouping: Grouping;
  readonly selectedKey: string | null;
  readonly onSelect: (pick: PoolPick<CardType>) => void;
  readonly onMove: (pick: PoolPick<CardType>) => void;
  readonly onInspect?: (pick: PoolPick<CardType>) => void;
  readonly presentation: DraftCardPresentation<CardType>;
}): ReactElement {
  const picks: readonly PoolPick<CardType>[] = props.pool.map((card, index) => ({ card, index }));
  const factsOf = (pick: PoolPick<CardType>): GroupingFacts => props.presentation.groupingFactsOf(pick.card);
  const side = picks.filter((pick) => props.sideboard.has(pick.index));
  // The sideboard is one column to the right of the deck's, as MTGO's deck
  // editor draws it beside the main deck: in the same region, so the box keeps
  // its one height and the extra column scrolls sideways with the rest rather
  // than taking a row from the pack. Drawn only once it holds a card; the head
  // above says how many it holds either way.
  const sideColumn: readonly Group<PoolPick<CardType>>[] =
    side.length === 0
      ? []
      : [
          {
            key: 'sideboard',
            label: SIDEBOARD_LABEL,
            cards: side.length,
            members: [...side].sort((a, b) => factsOf(a).name.localeCompare(factsOf(b).name)),
            manaValue: null,
            symbol: null,
          },
        ];
  return createElement(StripColumns<PoolPick<CardType>>, {
    groups: [
      ...groupMembers(
        picks.filter((pick) => !props.sideboard.has(pick.index)),
        factsOf,
        () => 1,
        props.grouping,
      ),
      ...sideColumn,
    ],
    factsOf: (pick) => ({
      ...props.presentation.stripFactsOf(pick.card, poolPickKey(pick, props.presentation.keyOf)),
      ...(props.poolFoils == null ? {} : { foil: props.poolFoils[pick.index] ?? false }),
    }),
    ...(props.selectedKey === null ? {} : { selectedKey: props.selectedKey }),
    onSelect: (strip: Strip<PoolPick<CardType>>) => {
      props.onSelect(strip.member);
    },
    // MTGO's double click moves a card between the deck and the sideboard; the
    // rail's labeled button under the card is the same move for a keyboard or a
    // touch screen, which have no double click.
    onActivate: (strip: Strip<PoolPick<CardType>>) => {
      props.onMove(strip.member);
    },
    ...(props.onInspect === undefined
      ? {}
      : {
          onMenu: (strip: Strip<PoolPick<CardType>>) => {
            props.onInspect?.(strip.member);
          },
        }),
    label: POOL_SECTION,
    box: DRAFT_STACK_BOX,
  });
}
