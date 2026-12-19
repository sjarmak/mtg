import { createElement, useEffect, useRef } from 'react';
import type { ReactElement } from 'react';
import type { SeatId } from '@mtg/engine';
import type { PlayChoice } from './prompt';
import { LEGAL_MOVES_LABEL } from './rail';

interface OpeningDialog {
  showModal?: () => void;
  setAttribute(name: string, value: string): void;
}

export interface BackendOpeningProps {
  readonly names: readonly string[];
  readonly viewer: SeatId;
  readonly selected: SeatId;
  readonly headline: string;
  readonly choices: readonly PlayChoice[];
  readonly busy: boolean;
  readonly error: string | null;
  readonly onChoose: (index: number) => void;
  readonly onBegin: () => void;
  readonly onClose: () => void;
}

export function BackendOpening(props: BackendOpeningProps): ReactElement {
  const dialog = useRef<OpeningDialog | null>(null);
  useEffect(() => {
    if (dialog.current?.showModal === undefined) dialog.current?.setAttribute('open', '');
    else dialog.current.showModal();
  }, []);
  const choosing = props.choices.length > 0;
  return createElement(
    'dialog',
    {
      ref: dialog,
      className: 'mtg-opening-roll mtg-opening-choice',
      'aria-label': props.headline,
      'aria-modal': true,
      'aria-busy': props.busy,
      onCancel: (event: { preventDefault(): void }): void => event.preventDefault(),
    },
    createElement(
      'div',
      { className: 'mtg-opening-roll__table' },
      ...props.names.map((name, seat) =>
        createElement(
          'div',
          {
            key: seat,
            className: 'mtg-opening-roll__seat mtg-opening-choice__seat',
            'data-seat': seat === props.viewer ? 'viewer' : 'opponent',
            'data-selected': seat === props.selected,
          },
          createElement('p', { className: 'mtg-opening-roll__name' }, name),
          createElement('span', { className: 'mtg-opening-choice__seal', 'aria-hidden': true }),
        ),
      ),
    ),
    createElement('p', { className: 'mtg-opening-roll__sentence', role: 'status' }, props.headline),
    props.error === null ? null : createElement('p', { role: 'alert' }, props.error),
    createElement(
      'div',
      {
        className: 'mtg-opening-roll__actions',
        ...(choosing ? { role: 'group', 'aria-label': LEGAL_MOVES_LABEL } : {}),
      },
      ...(choosing
        ? props.choices.map((choice, index) =>
            createElement(
              'button',
              {
                key: choice.index,
                type: 'button',
                className: 'mtg-btn',
                'data-variant': index === 0 ? 'primary' : undefined,
                disabled: props.busy,
                onClick: (): void => props.onChoose(choice.index),
              },
              choice.label,
            ),
          )
        : [
            createElement(
              'button',
              {
                key: 'begin',
                type: 'button',
                className: 'mtg-btn',
                'data-variant': 'primary',
                onClick: props.onBegin,
              },
              'Begin',
            ),
          ]),
    ),
    createElement(
      'button',
      { type: 'button', className: 'mtg-btn mtg-opening-choice__exit', onClick: props.onClose },
      'Exit game',
    ),
  );
}
