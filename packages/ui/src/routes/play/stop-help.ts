/**
 * What a set of stop marks does to play, beside the legend that says what each
 * mark is (issue 334).
 *
 * The legend names the shapes. It does not say where a pass will go, why a
 * marked step can go by with no question, or why the game stops at an unmarked
 * one. Those are three rules in `@mtg/kernel`'s `autopass.ts`
 * (`unstoppedPassChoice`, `stopWantsAQuestion` and `stackWantsAnAnswer`), and a
 * player who has never read them sees only that the bar sometimes seems to be
 * ignored.
 *
 * So a `?` beside the legend opens a drawing of the player's own stop set, the
 * two rows of `./PhaseBar.ts` with marks only where a stop is set, and the
 * rules as fixed sentences under it. It sits in the auto-pass panel rather
 * than on the bar, because the bar's width is part of the board's legibility
 * budget and the panel already has room, a close control and Escape.
 *
 * The drawing reads the live settings through `stopStateOf`, so it follows a
 * stop toggled while it is open. The sentences are wording only and decide
 * nothing; the kernel's rules stay in the kernel.
 */
import { createElement, useState } from 'react';
import type { ReactElement } from 'react';
import type { AutoPassSettings, Step, TurnSide } from '@mtg/kernel';
import { STOPPABLE_STEPS } from '@mtg/kernel';
import { stepAbbreviation } from './prompt';
import { STOP_ROW_MARKS, STOP_ROWS, STOP_STATE_SIDES, stopStateOf } from './stops';

/** The `?` button's accessible name. */
export const STOP_HELP_LABEL = 'How stops work';

/** The drawing's accessible name prefix; the rest lists the set stops. */
export const STOP_HELP_DIAGRAM_LABEL = 'Your stops';

/** The rules, in the order a player meets them. */
export const STOP_HELP_RULES: readonly string[] = [
  'Pass runs the game on to the next filled mark, and asks you there.',
  'A filled mark goes by without a question when all you could do there is tap for mana, or use a card you ignored for stops.',
  'A spell or ability on the stack that you could answer stops the game for you, at any step, marked or not.',
];

const ROW_WORDS: Readonly<Record<TurnSide, string>> = { yourTurn: 'own turn', theirTurn: "opponent's turn" };

function stopsOn(settings: AutoPassSettings, side: TurnSide): readonly Step[] {
  return STOPPABLE_STEPS.filter((step) => STOP_STATE_SIDES[stopStateOf(settings, step)].includes(side));
}

/** What the drawing says to a screen reader: the set stops, row by row. */
export function stopHelpDiagramName(settings: AutoPassSettings): string {
  const rows = STOP_ROWS.map((side) => {
    const steps = stopsOn(settings, side);
    return `${ROW_WORDS[side]}: ${steps.length === 0 ? 'none' : steps.map(stepAbbreviation).join(', ')}`;
  });
  return `${STOP_HELP_DIAGRAM_LABEL}. ${rows.join('; ')}`;
}

/** The sentences the two switches add when they change what the drawing means. */
export function stopHelpNotes(settings: AutoPassSettings): readonly string[] {
  if (!settings.enabled) return ['Full control is on, so every priority asks, whatever the marks say.'];
  if (!settings.passUnstopped) {
    return ['Only my stops is off, so a step with no mark still asks whenever you have a play there.'];
  }
  return [];
}

function diagram(settings: AutoPassSettings): ReactElement {
  const cell = (side: TurnSide, step: Step): ReactElement => {
    const set = STOP_STATE_SIDES[stopStateOf(settings, step)].includes(side);
    return createElement(
      'span',
      { key: `${side}-${step}`, className: 'mtg-stop-help__mark', 'data-set': set },
      set ? STOP_ROW_MARKS[side].set : '',
    );
  };
  return createElement(
    'div',
    { className: 'mtg-stop-help__diagram', role: 'img', 'aria-label': stopHelpDiagramName(settings) },
    ...STOPPABLE_STEPS.map((step) =>
      createElement(
        'span',
        { key: step, className: 'mtg-stop-help__step', 'aria-hidden': true },
        cell('theirTurn', step),
        createElement('span', { className: 'mtg-stop-help__name' }, stepAbbreviation(step)),
        cell('yourTurn', step),
      ),
    ),
  );
}

export interface StopHelpProps {
  readonly settings: AutoPassSettings;
}

/** The `?` and, while it is pressed, the drawing and the rules. */
export function StopHelp(props: StopHelpProps): ReactElement {
  const [open, setOpen] = useState(false);
  return createElement(
    'div',
    { className: 'mtg-stop-help', 'data-open': open },
    createElement(
      'button',
      {
        type: 'button',
        className: 'mtg-btn mtg-stop-help__toggle',
        'aria-label': STOP_HELP_LABEL,
        'aria-expanded': open,
        onClick: (): void => {
          setOpen(!open);
        },
      },
      '?',
    ),
    open
      ? createElement(
          'div',
          { className: 'mtg-stop-help__body' },
          diagram(props.settings),
          createElement(
            'ul',
            { className: 'mtg-stop-help__rules' },
            ...[...STOP_HELP_RULES, ...stopHelpNotes(props.settings)].map((rule) =>
              createElement('li', { key: rule }, rule),
            ),
          ),
        )
      : null,
  );
}
