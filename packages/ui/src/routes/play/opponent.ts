/**
 * Which bot sits across a kernel table: greedy, or the strong bot.
 *
 * Strong is the default for new kernel games. The strong bot (`@mtg/sim/strong`) plays
 * greedy's moves and overrules them where playing a turn ahead finds better,
 * which is stronger and slower: a move it searches costs tens to hundreds of
 * milliseconds rather than one. It is chosen before play and kept per browser,
 * and it is read when a game is dealt. A game already on
 * the table keeps the bot it was dealt, because a session replays its bot's
 * answers and swapping the bot mid-game would replay a different game.
 *
 * Printed sets play Forge's AI and ignore it.
 */
import { createElement, useCallback, useState } from 'react';
import type { ReactElement } from 'react';
import { OptionSheetSelect } from '../../app/OptionSheetSelect';
import { readStored, writeStored } from '../deck/local-store';

export type OpponentKind = 'greedy' | 'strong';

export const OPPONENT_KEY = 'mtg.opponent';
export function readOpponent(): OpponentKind {
  return readStored(OPPONENT_KEY) === 'greedy' ? 'greedy' : 'strong';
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

/** Only supported game bots: kernel policies and Forge's engine-owned AI never mix. */
export function BotChoice(
  props: { readonly engine: 'kernel'; readonly opponent: OpponentHandle } | { readonly engine: 'forge' },
): ReactElement {
  const label = props.engine === 'kernel' ? 'Bot' : 'Bot · Forge engine';
  return createElement(
    'label',
    {
      className: 'mtg-field',
    },
    label,
    createElement(OptionSheetSelect, {
      label,
      value: props.engine === 'kernel' ? props.opponent.kind : 'forge',
      disabled: props.engine === 'forge',
      options:
        props.engine === 'kernel'
          ? [
              { value: 'strong', label: 'Strong', detail: 'Looks ahead' },
              { value: 'greedy', label: 'Greedy', detail: 'Instant moves' },
            ]
          : [{ value: 'forge', label: 'Forge (default)' }],
      onChange: (kind: string): void => {
        if (props.engine === 'kernel' && (kind === 'strong' || kind === 'greedy'))
          props.opponent.setKind(kind);
      },
    }),
  );
}
