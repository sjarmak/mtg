/**
 * Which bot sits across a kernel table: greedy, or the strong bot.
 *
 * Greedy is the default and stays it. The strong bot (`@mtg/sim/strong`) plays
 * greedy's moves and overrules them where playing a turn ahead finds better,
 * which is stronger and slower: a move it searches costs tens to hundreds of
 * milliseconds rather than one. It is a person's choice, held per browser like
 * the feedback switch, and it is read when a game is dealt. A game already on
 * the table keeps the bot it was dealt, because a session replays its bot's
 * answers and swapping the bot mid-game would replay a different game.
 *
 * Printed sets play Forge's AI and ignore it.
 */
import { createElement, useCallback, useState } from 'react';
import type { ReactElement } from 'react';
import { readStored, writeStored } from '../deck/local-store';

export type OpponentKind = 'greedy' | 'strong';

export const OPPONENT_KEY = 'mtg.opponent';
export const OPPONENT_TOGGLE_LABEL = 'Strong bot';

export function readOpponent(): OpponentKind {
  return readStored(OPPONENT_KEY) === 'strong' ? 'strong' : 'greedy';
}

/** Records the choice; false means it will not survive a reload. */
export function writeOpponent(kind: OpponentKind): boolean {
  return writeStored(OPPONENT_KEY, kind);
}

export interface OpponentHandle {
  readonly kind: OpponentKind;
  setKind(kind: OpponentKind): void;
}

export function useOpponent(): OpponentHandle {
  const [kind, setState] = useState<OpponentKind>(readOpponent);
  const setKind = useCallback((next: OpponentKind): void => {
    writeOpponent(next);
    setState(next);
  }, []);
  return { kind, setKind };
}

export interface OpponentToggleProps {
  readonly kind: OpponentKind;
  readonly onChange: (kind: OpponentKind) => void;
}

/** A pressed button in the shell bar, beside the feedback switch. */
export function OpponentToggle(props: OpponentToggleProps): ReactElement {
  const strong = props.kind === 'strong';
  return createElement(
    'button',
    {
      type: 'button',
      className: 'mtg-btn mtg-opponent-toggle',
      'aria-pressed': strong ? 'true' : 'false',
      'aria-label': OPPONENT_TOGGLE_LABEL,
      title: strong
        ? 'Strong bot is on: new games on generated sets deal the look-ahead opponent'
        : 'Turn on to deal the stronger, slower look-ahead opponent in new games on generated sets',
      onClick: (): void => {
        props.onChange(strong ? 'greedy' : 'strong');
      },
    },
    strong ? 'Strong bot on' : 'Strong bot',
  );
}
