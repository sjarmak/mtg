/**
 * A stepwise move, drawn as the staged cast is drawn (`./cast-panel.ts`).
 *
 * The same box, the same step strip and the same two ways out, because a player
 * walking a sacrifice-and-target activation is doing what a player aiming a
 * spell is doing and the two should not look like different tools. What this
 * adds is the shape `./steps.ts` needs that a cast does not: a question whose
 * answer is a group ("choose up to two"), with the members picked so far shown
 * as pressed toggles and a Done button once the group may close, and a final
 * list for the rare move whose remaining options no facet separates.
 *
 * Every answer here is also reachable on the board: `./selection.ts` turns the
 * open question into the targeting gesture, so the cards that answer it light
 * and a click (or a tap) on one records it. The panel keeps the complete
 * candidate list for the reason `./rail.ts` keeps the complete move list — it is
 * the keyboard and screen-reader path, and the only path for an answer that is
 * not drawn on the table (a card in the library, a value of X).
 */
import { createElement, Fragment } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { JHOIRA_AVATAR_NAME, MOMIR_AVATAR_NAME } from '@mtg/kernel';
import { Card } from '../../card/Card';
import type { CardArt } from '../../card/ArtSlot';
import { castInspectLabel } from './cast-panel';
import { choiceButton, choiceLabel } from './choice-button';
import type { PlayChoice } from './prompt';
import type { StepAsk, StepMember, StepOption, StepPlan, StepStage } from './steps';

/** The accessible name of the panel holding a move in progress. */
export function stepLabel(title: string): string {
  return `Choosing for ${title}`;
}

/** Takes back the last answer and keeps the move. */
export const STEP_BACK_LABEL = 'Back a step';

/** Drops the move. Nothing has reached the kernel. */
export function stepCancelLabel(title: string): string {
  if (title === MOMIR_AVATAR_NAME) return 'Cancel Momir';
  if (title === JHOIRA_AVATAR_NAME) return 'Cancel Jhoira';
  return `Cancel ${title}`;
}

/** Closes a group question at the members picked so far. */
export function stepDoneLabel(stage: StepAsk): string {
  return stage.chosen.length === 0 ? 'Choose none' : 'Done choosing';
}

function stepList(stage: StepStage): ReactElement {
  const current = stage.kind === 'ask' ? stage.step : 'Confirm';
  return createElement(
    'ol',
    // The role is stated because the sheet takes the markers off; `./cast-panel.ts`.
    { className: 'mtg-cast__steps', role: 'list' },
    ...stage.steps.map((name) =>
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

function summary(lines: readonly string[]): ReactNode {
  if (lines.length === 0) return null;
  return createElement(
    'ul',
    { className: 'mtg-cast__aims', role: 'list' },
    ...lines.map((line) => createElement('li', { key: line, className: 'mtg-cast__aim' }, line)),
  );
}

/** What the board lights for this question, said in the hint; null when nothing. */
function boardHint(stage: StepAsk): string | null {
  const members = [...stage.candidates, ...stage.chosen];
  const cards = members.some((member) => member.target !== null && member.target.kind !== 'player');
  const players = members.some((member) => member.target?.kind === 'player');
  if (!cards && !players) return null;
  const what = cards && players ? 'card or player' : cards ? 'card' : 'player';
  return `Choose a highlighted ${what}.`;
}

function memberButton(
  member: StepMember,
  pressed: boolean | null,
  focus: boolean,
  onPress: (member: StepMember) => void,
  art: CardArt | null = null,
): ReactElement {
  if (member.face !== undefined) {
    const footnote =
      member.label !== `Cast ${member.face.name}` && member.label !== `Play ${member.face.name}`
        ? member.label
        : undefined;
    return createElement(Card, {
      key: member.key,
      card: member.face,
      art: 'modalLand' in member.face && member.face.modalLand !== undefined ? art : null,
      size: 'board',
      ...(footnote === undefined ? {} : { footnote }),
      autoFocus: focus,
      onSelect: () => onPress(member),
    });
  }
  return createElement(
    'button',
    {
      key: member.key,
      type: 'button',
      className: 'mtg-choice',
      ...(pressed === null ? {} : { 'aria-pressed': pressed }),
      ...(focus ? { autoFocus: true } : {}),
      onClick: () => {
        onPress(member);
      },
    },
    choiceLabel(member.label),
  );
}

function askBody(stage: StepAsk, { onPress, cardChoices, sourceArt }: StepPanelInput): ReactNode {
  const grouped = stage.facet.kind !== 'one';
  const faces = stage.candidates.some((member) => member.face !== undefined);
  const actions = stage.facet.id === 'move' && !faces;
  const art = faces ? (sourceArt ?? null) : null;
  // A set's chosen members stay pressable so a second press takes one back,
  // which is the same toggle a second click on its card makes. A sequence's
  // members are positions, so they are listed in order and Back undoes one.
  const chosen =
    stage.chosen.length === 0
      ? null
      : stage.facet.kind === 'set'
        ? stage.chosen
            .filter((member) => member.target === null || member.target.kind === 'player')
            .map((member) => memberButton(member, true, false, onPress))
        : [
            createElement(
              'ol',
              { key: 'order', className: 'mtg-cast__aims mtg-steps__order' },
              ...stage.chosen.map((member, at) =>
                createElement('li', { key: member.key }, `${String(at + 1)}. ${member.label}`),
              ),
            ),
          ];
  return createElement(
    Fragment,
    null,
    createElement(
      'p',
      { className: 'mtg-cast__ask', role: 'status' },
      stage.targetCount !== undefined
        ? `Choose ${stage.targetCount.min < stage.targetCount.max ? 'up to ' : ''}${String(stage.targetCount.max)} targets: ${String(stage.chosen.length)}/${String(stage.targetCount.max)}`
        : stage.cardCount === undefined
          ? faces
            ? 'Choose a face to play'
            : stage.facet.ask
          : `${stage.facet.ask}: ${String(stage.chosen.length)}/${String(stage.cardCount)}`,
    ),
    boardHint(stage) === null ? null : createElement('p', { className: 'mtg-steps__hint' }, boardHint(stage)),
    summary(stage.summary),
    createElement(
      'div',
      {
        className: 'mtg-picker__list',
        'data-card-options': faces ? '' : undefined,
        'data-action-options': actions ? '' : undefined,
      },
      ...(chosen ?? []),
      ...stage.candidates
        .filter(
          (member) =>
            member.target === null ||
            member.target.kind === 'player' ||
            cardChoices?.has(member.key) === true,
        )
        .map((member, at) => memberButton(member, grouped ? false : null, at === 0, onPress, art)),
    ),
  );
}

function submitChoice(plan: StepPlan, option: StepOption, label: string): PlayChoice {
  return {
    index: option.index,
    label,
    detail: null,
    kind: option.kind,
    oids: plan.source === null ? [] : [plan.source],
  };
}

function confirmLabel(plan: StepPlan, stage: Extract<StepStage, { readonly kind: 'confirm' }>): string {
  if (stage.option.kind === 'playLand') return stage.option.label;
  if (plan.options.some((option) => option.kind !== plan.options[0]?.kind)) {
    if (stage.summary.length === 0) return stage.option.label;
    switch (stage.option.kind) {
      case 'activateAbility':
        return `Activate ${plan.title}`;
      case 'castSpell':
      case 'beginCastSpell':
        return `Cast ${plan.title}`;
      default:
        return stage.option.label;
    }
  }
  return plan.verb;
}

function stageBody(plan: StepPlan, stage: StepStage, input: StepPanelInput): ReactNode {
  switch (stage.kind) {
    case 'ask':
      return askBody(stage, input);
    case 'confirm':
      return createElement(
        Fragment,
        null,
        createElement('p', { className: 'mtg-cast__ask', role: 'status' }, 'Confirm'),
        summary(stage.summary),
        createElement(
          'div',
          { className: 'mtg-picker__list' },
          choiceButton(submitChoice(plan, stage.option, confirmLabel(plan, stage)), input.onChoose, true),
        ),
      );
    case 'choose':
      return createElement(
        Fragment,
        null,
        createElement('p', { className: 'mtg-cast__ask', role: 'status' }, 'Choose one'),
        summary(stage.summary),
        createElement(
          'div',
          { className: 'mtg-picker__list' },
          ...stage.options.map((option, at) =>
            choiceButton(
              { ...submitChoice(plan, option, option.label), detail: option.detail },
              input.onChoose,
              at === 0,
            ),
          ),
        ),
      );
  }
}

export interface StepPanelInput {
  readonly plan: StepPlan;
  readonly stage: StepStage;
  readonly sourceArt?: CardArt | null | undefined;
  readonly cardChoices?: ReadonlySet<string> | undefined;
  /** Answers the open question with one member (or, for a group, toggles it). */
  readonly onPress: (member: StepMember) => void;
  /** Closes a group question at the members picked so far. */
  readonly onDone: (facet: string) => void;
  /** Takes back the last answer, or null at the first question. */
  readonly onBack: (() => void) | null;
  /** Drops the move, or null where there is no move to drop (a decision that must be answered). */
  readonly onCancel: (() => void) | null;
  /** Submits the finished move by its index in the pending enumeration. */
  readonly onChoose: (index: number) => void;
}

export function stepPanel(input: StepPanelInput): ReactElement {
  const { plan, stage, onBack, onCancel } = input;
  const done =
    stage.kind === 'ask' && (stage.canFinish || stage.cardCount !== undefined)
      ? createElement(
          'button',
          {
            type: 'button',
            className: 'mtg-btn mtg-steps__done',
            disabled: !stage.canFinish,
            onClick: () => input.onDone(stage.facet.id),
          },
          stage.cardCount === undefined ? stepDoneLabel(stage) : 'Confirm',
        )
      : null;
  return createElement(
    'div',
    {
      className: 'mtg-picker mtg-cast mtg-steps',
      'data-stage': stage.kind,
      role: 'group',
      'aria-label': stepLabel(plan.title),
    },
    createElement('span', { className: 'mtg-picker__title' }, plan.title),
    stepList(stage),
    stageBody(plan, stage, input),
    onBack === null && onCancel === null && done === null && plan.source === null
      ? null
      : createElement(
          'div',
          { className: 'mtg-cast__controls' },
          done,
          onBack === null
            ? null
            : createElement(
                'button',
                { type: 'button', className: 'mtg-btn', onClick: onBack },
                STEP_BACK_LABEL,
              ),
          plan.source === null
            ? null
            : createElement(
                'button',
                {
                  type: 'button',
                  className: 'mtg-btn',
                  'aria-label': castInspectLabel(plan.title),
                  'data-permanent-key': plan.source,
                  'data-inspect-full': true,
                },
                'Inspect',
              ),
          onCancel === null
            ? null
            : createElement(
                'button',
                { type: 'button', className: 'mtg-btn', onClick: onCancel },
                stepCancelLabel(plan.title),
              ),
        ),
  );
}

/** Kernel-owned plural targeting: each tap submits one of the pending adds. */
export function pluralTargetPanel(
  title: string,
  ask: string,
  choices: readonly PlayChoice[],
  done: number | null,
  onChoose: (index: number) => void,
): ReactElement {
  return createElement(
    'div',
    { className: 'mtg-picker mtg-cast mtg-steps', role: 'group', 'aria-label': stepLabel(title) },
    createElement('span', { className: 'mtg-picker__title' }, title),
    createElement('p', { className: 'mtg-cast__ask', role: 'status' }, ask),
    createElement(
      'div',
      { className: 'mtg-picker__list' },
      ...choices
        .filter((choice) => (choice.aimedAt?.length ?? 0) === 0)
        .map((choice) => choiceButton(choice, onChoose)),
    ),
    createElement(
      'div',
      { className: 'mtg-cast__controls' },
      done === null
        ? null
        : createElement(
            'button',
            {
              type: 'button',
              className: 'mtg-btn mtg-steps__done',
              onClick: () => onChoose(done),
            },
            'Done choosing',
          ),
    ),
  );
}
