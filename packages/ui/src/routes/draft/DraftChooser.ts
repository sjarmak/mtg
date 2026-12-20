import { createElement, Fragment, useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import type { SetOrigin } from '../../lab/set-origin';
import { playButton, savedRunSelect } from '../play/PlayLanding';
import type { SetGuideData } from './set-guide';
import { SET_GUIDE_BUTTON_LABEL, SetGuideSheet } from './SetGuideSheet';

export const DRAFT_SET_LABEL = 'Draft';
export const DRAFT_NEW_LABEL = 'New draft';
export const DRAFT_RESUME_LABEL = 'Saved drafts';
export const DRAFT_CHAOS_LABEL = 'Chaos Draft';
export const DRAFT_CHAOS_START_LABEL = 'Start Chaos Draft';
export const DRAFT_CHAOS_RANDOM_LABEL = 'Random Chaos';
export const DRAFT_SUPREME_LABEL = 'Supreme Draft';

export interface ChaosSetOption {
  readonly stem: string;
  readonly name: string;
  readonly code?: string | null;
  readonly origin?: SetOrigin;
}

export function draftResumeNote(picksMade: number, totalPicks: number): string {
  return `${String(picksMade)} of ${String(totalPicks)} picks made`;
}

export type DraftOffer =
  | { readonly kind: 'offer'; readonly note: string; readonly onResume: () => void }
  | { readonly kind: 'none' };

export interface DraftChooserProps {
  readonly offer?: DraftOffer;
  readonly onNew: () => void;
  readonly chaosOptions?: readonly ChaosSetOption[];
  readonly defaultChaosStem?: string;
  readonly onStartChaos?: (packs: readonly [string, string, string]) => void;
  readonly onRandomChaos?: () => void;
  readonly onStartSupreme?: () => void;
  readonly setGuide?: SetGuideData | (() => SetGuideData);
  readonly after?: ReactElement | null;
}

function initialChaosPacks(
  options: readonly ChaosSetOption[],
  defaultStem: string | undefined,
): readonly [string, string, string] {
  const fallback = defaultStem ?? options[0]?.stem ?? '';
  if (options.length === 0) return [fallback, fallback, fallback];
  const first = options.find((opt) => opt.stem === defaultStem)?.stem ?? options[0]?.stem ?? fallback;
  const second = options.find((opt) => opt.stem !== first)?.stem ?? first;
  const third = options.find((opt) => opt.stem !== first && opt.stem !== second)?.stem ?? second;
  return [first, second, third];
}

export function DraftChooser({
  offer,
  onNew,
  chaosOptions,
  defaultChaosStem,
  onStartChaos,
  onRandomChaos,
  onStartSupreme,
  setGuide,
  after,
}: DraftChooserProps): ReactElement {
  const [chaosOpen, setChaosOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const resolvedGuide =
    guideOpen && setGuide !== undefined ? (typeof setGuide === 'function' ? setGuide() : setGuide) : null;
  const options = chaosOptions ?? [];
  const [packs, setPacks] = useState<readonly [string, string, string]>(() =>
    initialChaosPacks(options, defaultChaosStem),
  );
  const optionKey = options.map((opt) => opt.stem).join('\n');

  useEffect(() => {
    if (options.length === 0) return;
    const valid = new Set(options.map((opt) => opt.stem));
    setPacks((current) =>
      current.every((stem) => valid.has(stem)) ? current : initialChaosPacks(options, defaultChaosStem),
    );
  }, [optionKey, defaultChaosStem]);

  const canChaos = onStartChaos !== undefined && options.length > 0;
  const setPack = (slot: 0 | 1 | 2, stem: string): void => {
    setPacks((current) => [
      slot === 0 ? stem : current[0],
      slot === 1 ? stem : current[1],
      slot === 2 ? stem : current[2],
    ]);
  };

  return createElement(
    Fragment,
    null,
    createElement(
      'section',
      { className: 'mtg-toolbar mtg-draft-chooser', 'aria-label': DRAFT_SET_LABEL },
      playButton(DRAFT_NEW_LABEL, 'primary', onNew),
      canChaos
        ? createElement(
            'button',
            {
              type: 'button',
              className: 'mtg-btn',
              'aria-expanded': chaosOpen,
              'aria-pressed': chaosOpen,
              onClick: (): void => setChaosOpen((open) => !open),
            },
            DRAFT_CHAOS_LABEL,
          )
        : null,
      onStartSupreme === undefined
        ? null
        : createElement(
            'button',
            {
              type: 'button',
              className: 'mtg-btn',
              title: '18 fresh packs · pick 2 cards per pack, discard the rest · instant solo draft',
              onClick: onStartSupreme,
            },
            DRAFT_SUPREME_LABEL,
          ),
      setGuide === undefined
        ? null
        : createElement(
            'button',
            {
              type: 'button',
              className: 'mtg-btn mtg-draft__guide-btn',
              'aria-haspopup': 'dialog',
              onClick: (): void => setGuideOpen(true),
            },
            SET_GUIDE_BUTTON_LABEL,
          ),
      offer?.kind === 'offer'
        ? savedRunSelect(DRAFT_RESUME_LABEL, [{ value: 'resume', label: offer.note }], offer.onResume)
        : null,
      after ?? null,
    ),
    resolvedGuide === null
      ? null
      : createElement(SetGuideSheet, {
          guide: resolvedGuide,
          onClose: (): void => setGuideOpen(false),
        }),
    canChaos && chaosOpen
      ? createElement(
          'section',
          {
            className: 'mtg-playsection mtg-chaos-setup',
            'data-boxed': 'true',
            'aria-label': 'Chaos Draft setup',
          },
          createElement(
            'div',
            { className: 'mtg-chaos-setup__head' },
            createElement('h2', { className: 'mtg-playsection__title' }, DRAFT_CHAOS_LABEL),
            createElement(
              'span',
              { className: 'mtg-chaos-setup__hint' },
              'Choose Pack 1, Pack 2, and Pack 3 from any native Limited set',
            ),
          ),
          createElement(
            'div',
            { className: 'mtg-chaos-setup__packs' },
            ...([0, 1, 2] as const).map((slot) =>
              createElement(
                'label',
                { key: slot, className: 'mtg-field mtg-chaos-setup__slot' },
                createElement('span', { className: 'mtg-chaos-setup__label' }, `Pack ${String(slot + 1)}`),
                createElement(
                  'select',
                  {
                    className: 'mtg-select mtg-chaos-setup__select',
                    'aria-label': `Pack ${String(slot + 1)} set`,
                    value: packs[slot],
                    onChange: (event: { currentTarget: { value: string } }): void =>
                      setPack(slot, event.currentTarget.value),
                  },
                  ...options.map((opt) =>
                    createElement('option', { key: opt.stem, value: opt.stem }, opt.name),
                  ),
                ),
              ),
            ),
          ),
          createElement(
            'div',
            { className: 'mtg-chaos-setup__actions' },
            playButton(DRAFT_CHAOS_START_LABEL, 'primary', () => onStartChaos(packs)),
            onRandomChaos === undefined ? null : playButton(DRAFT_CHAOS_RANDOM_LABEL, null, onRandomChaos),
          ),
        )
      : null,
  );
}
