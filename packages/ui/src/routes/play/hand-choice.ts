import { createElement, useState } from 'react';
import type { Action, Choice, Decision, GameState, ObjectId } from '@mtg/kernel';
import { nameOf } from './naming';

type HandDecision = Extract<Decision, { kind: 'mulligan' | 'discard' | 'handDiscard' }>;

function handAnswer(action: Action): readonly ObjectId[] | null {
  switch (action.type) {
    case 'keepHand':
      return action.bottom;
    case 'discard':
    case 'chooseDiscards':
      return action.oids;
    default:
      return null;
  }
}

function chooseHand(decision: HandDecision, oids: readonly ObjectId[], indexed: boolean): Choice | null {
  const index = decision.options.findIndex((action) => {
    const answer = handAnswer(action);
    return answer?.length === oids.length && answer.every((oid, at) => oid === oids[at]);
  });
  if (index >= 0) return index;
  if (indexed) return null;
  // Wide hands are enumerated as prefixes. A local table can submit the final
  // set directly through the same kernel validation as any constructed move.
  const { player } = decision;
  if (decision.kind === 'mulligan') return { type: 'keepHand', player, bottom: oids };
  return { type: decision.kind === 'discard' ? 'discard' : 'chooseDiscards', player, oids };
}

export function useHandChoice(
  decision: Decision | null,
  state: GameState,
  indexed: boolean,
  onChoose: (choice: Choice) => void,
) {
  const [picks, setPicks] = useState<{ decision: Decision; oids: readonly ObjectId[] } | null>(null);
  if (
    decision === null ||
    (decision.kind !== 'mulligan' && decision.kind !== 'discard' && decision.kind !== 'handDiscard') ||
    decision.count === 0 ||
    (decision.kind === 'discard' && decision.count === 1)
  )
    return null;
  const chosen = picks?.decision === decision ? picks.oids : [];
  const locked = state.pendingSelection ?? [];
  const answers = decision.options.flatMap((option) => {
    const answer = handAnswer(option);
    return answer === null ? [] : [answer];
  });
  const first = answers[0];
  // Remote tables only take enumerated indices for these actions. Keep their
  // canonical prefix steps when wide, and exclude earlier cards even after
  // the remaining suffix fits in the enumeration.
  const prefix = indexed && first !== undefined && first.length < decision.count;
  const limit = prefix ? 1 : decision.count - locked.length;
  const candidates = indexed
    ? [...new Set(answers.flatMap((answer) => answer.slice(locked.length)))]
    : decision.hand.filter((oid) => !locked.includes(oid));
  const toggle = (oid: ObjectId): void => {
    if (!candidates.includes(oid)) return;
    if (chosen.includes(oid)) setPicks({ decision, oids: chosen.filter((one) => one !== oid) });
    else if (chosen.length < limit) setPicks({ decision, oids: [...chosen, oid] });
  };
  const selected = new Set([...locked, ...chosen]);
  const choice =
    chosen.length === limit
      ? chooseHand(
          decision,
          decision.hand.filter((oid) => selected.has(oid)),
          indexed,
        )
      : null;
  const confirm = (): void => {
    if (choice !== null) onChoose(choice);
  };
  const bottom = decision.kind === 'mulligan';
  const mulligan = decision.options.findIndex((action) => action.type === 'mulligan');
  const action = bottom ? 'put on the bottom' : 'discard';
  const visibleHand = decision.kind !== 'handDiscard' || decision.owner === decision.player;
  const panel = createElement(
    'div',
    { className: 'mtg-picker mtg-cast mtg-hand-choice', role: 'group', 'aria-label': 'Hand selection' },
    createElement(
      'p',
      { className: 'mtg-cast__ask', role: 'status' },
      `Choose ${String(decision.count)} to ${action}: ${String(selected.size)}/${String(decision.count)}`,
    ),
    visibleHand
      ? null
      : createElement(
          'div',
          { className: 'mtg-picker__list' },
          ...candidates.map((oid) =>
            createElement(
              'button',
              {
                key: oid,
                type: 'button',
                className: 'mtg-choice',
                'aria-pressed': selected.has(oid),
                onClick: () => toggle(oid),
              },
              nameOf(state, oid),
            ),
          ),
        ),
    createElement(
      'div',
      { className: 'mtg-cast__controls' },
      createElement(
        'button',
        {
          type: 'button',
          className: 'mtg-btn',
          'data-variant': 'primary',
          disabled: choice === null,
          onClick: confirm,
        },
        prefix ? 'Choose next' : 'Confirm',
      ),
      mulligan < 0
        ? null
        : createElement(
            'button',
            { type: 'button', className: 'mtg-btn', onClick: () => onChoose(mulligan) },
            'Mulligan',
          ),
    ),
  );
  return { candidates: visibleHand ? candidates : [], selected, toggle, panel };
}
