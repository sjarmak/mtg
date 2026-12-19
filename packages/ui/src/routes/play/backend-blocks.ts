import { createElement, useState } from 'react';
import type { ReactNode } from 'react';
import type { PendingDecision, PlayInteraction } from '@mtg/engine';
import type { TargetControl } from './selection';

export function useBackendBlocks(
  decision: PendingDecision | null,
  play: PlayInteraction | undefined,
  revision: number,
  submit: (move: string) => void,
): { readonly targeting: TargetControl; readonly controls: ReactNode } | null {
  const [selection, setSelection] = useState<{ readonly revision: number; readonly oid: string } | null>(
    null,
  );
  if (play?.blockers === undefined || decision === null || decision.input !== undefined) return null;
  const { confirm } = play.blockers;
  const assignments = decision.options.filter(({ id }) => id !== confirm && id !== play.concede);
  const pairs = assignments.flatMap((option) => {
    const source = play.objectActions.find(
      (action) => action.category === 'combat' && action.move === option.id,
    );
    const blocker = option.targets.find((one) => one.oid === source?.oid);
    const attacker = option.targets.find((one) => one.oid !== source?.oid);
    return blocker === undefined || attacker === undefined || option.targets.length !== 2
      ? []
      : [{ blocker, attacker, move: option.id }];
  });
  if (
    pairs.length !== assignments.length ||
    new Set(pairs.map(({ blocker, attacker }) => JSON.stringify([blocker.oid, attacker.oid]))).size !==
      pairs.length
  )
    return null;

  const selected = selection?.revision === revision ? selection.oid : null;
  const attackers = pairs.filter(({ blocker }) => blocker.oid === selected);
  const choices = [...pairs.map(({ blocker }) => blocker), ...attackers.map(({ attacker }) => attacker)];
  const aim = (oid: string): void => {
    if (oid === selected) {
      setSelection(null);
      return;
    }
    const matches = pairs.filter(({ blocker }) => blocker.oid === oid);
    const move = (matches.length === 1 ? matches[0] : attackers.find(({ attacker }) => attacker.oid === oid))
      ?.move;
    if (move !== undefined) submit(move);
    else if (matches.length > 1) setSelection({ revision, oid });
  };
  return {
    targeting: {
      oid: 'block-assignment',
      stage: {
        candidates: choices.map(({ oid, name }) => ({ target: { kind: 'card', oid }, label: name })),
      },
      selected: new Set(selected === null ? [] : [selected]),
      aim,
      aimSpell: (): void => {},
      aimPlayer: (): void => {},
    },
    controls: createElement(
      'button',
      {
        type: 'button',
        className: 'mtg-combat__button',
        'data-kind': 'confirm',
        disabled: confirm === null || selected !== null,
        onClick: (): void => {
          if (confirm !== null) submit(confirm);
        },
      },
      'Declare blockers',
    ),
  };
}
