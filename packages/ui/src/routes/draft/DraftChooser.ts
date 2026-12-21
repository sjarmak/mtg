import { createElement, Fragment, useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { OptionSheetSelect } from '../../app/OptionSheetSelect';
import type { SetOrigin } from '../../lab/set-origin';
import { playButton, savedRunSelect } from '../play/PlayLanding';
import { CUBE_EXPLORE_CARDS_LABEL, CubeBrowser } from './CubeBrowser';
import type { SetGuideData } from './set-guide';
import { SET_GUIDE_BUTTON_LABEL, SetGuideSheet } from './SetGuideSheet';

export const DRAFT_SET_LABEL = 'Draft';
export const DRAFT_MODE_SET_LABEL = 'Set Draft';
export const DRAFT_NEW_LABEL = 'New draft';
export const DRAFT_CONFIRM_NEW_LABEL = 'Start new? (replaces saved)';
export const DRAFT_RESUME_BUTTON_LABEL = 'Resume saved draft';
export const DRAFT_RESUME_LABEL = 'Saved drafts';
export const DRAFT_CHAOS_LABEL = 'Chaos Draft';
export const DRAFT_CHAOS_START_LABEL = 'Start Chaos Draft';
export const DRAFT_CHAOS_RANDOM_LABEL = 'Random Chaos';
export const DRAFT_SUPREME_LABEL = 'Supreme Draft';
export const DRAFT_CUBES_LABEL = 'Cubes';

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

export interface DraftSavedResume {
  readonly label?: string;
  readonly note?: string;
  readonly onResume: () => void;
}

export interface DraftChooserProps {
  readonly offer?: DraftOffer;
  readonly savedResume?: DraftSavedResume;
  readonly confirmNewOverwrite?: boolean;
  readonly activeSourceName?: string;
  readonly activeSourceCode?: string;
  readonly activeSourceMeta?: string;
  readonly onNew: () => void;
  readonly chaosOptions?: readonly ChaosSetOption[];
  readonly defaultChaosStem?: string;
  readonly onStartChaos?: (packs: readonly [string, string, string]) => void;
  readonly onRandomChaos?: () => void;
  readonly onStartSupreme?: () => void;
  readonly setGuide?: SetGuideData | (() => SetGuideData);
  readonly activeCubeId?: string | null;
  readonly activeCubeExploreStem?: string;
  readonly initialCubesOpen?: boolean;
  readonly onSelectCube?: (cubeId: string) => void;
  readonly onExploreCubeCards?: (poolStem: string) => void;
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
  savedResume,
  confirmNewOverwrite,
  activeSourceName,
  activeSourceCode,
  activeSourceMeta,
  onNew,
  chaosOptions,
  defaultChaosStem,
  onStartChaos,
  onRandomChaos,
  onStartSupreme,
  setGuide,
  activeCubeId = null,
  activeCubeExploreStem,
  initialCubesOpen = false,
  onSelectCube,
  onExploreCubeCards,
  after,
}: DraftChooserProps): ReactElement {
  const [draftMode, setDraftMode] = useState<'set' | 'chaos' | 'cubes'>(initialCubesOpen ? 'cubes' : 'set');
  const [guideOpen, setGuideOpen] = useState(false);
  const [confirmingNew, setConfirmingNew] = useState(false);

  useEffect(() => {
    if (initialCubesOpen) setDraftMode('cubes');
  }, [initialCubesOpen]);

  useEffect(() => {
    if (confirmNewOverwrite !== true) setConfirmingNew(false);
  }, [confirmNewOverwrite]);

  useEffect(() => {
    if (!confirmingNew) return undefined;
    const doc = (
      globalThis as {
        readonly document?: {
          addEventListener(type: string, listener: (event: { readonly key?: string }) => void): void;
          removeEventListener(type: string, listener: (event: { readonly key?: string }) => void): void;
        };
      }
    ).document;
    if (doc === undefined) return undefined;
    const onKeyDown = (event: { readonly key?: string }): void => {
      if (event.key === 'Escape') setConfirmingNew(false);
    };
    doc.addEventListener('keydown', onKeyDown);
    return () => {
      doc.removeEventListener('keydown', onKeyDown);
    };
  }, [confirmingNew]);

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
  const canBrowseCubes = onSelectCube !== undefined || onExploreCubeCards !== undefined;
  const setPack = (slot: 0 | 1 | 2, stem: string): void => {
    setPacks((current) => [
      slot === 0 ? stem : current[0],
      slot === 1 ? stem : current[1],
      slot === 2 ? stem : current[2],
    ]);
  };
  const effectiveResume =
    savedResume ??
    (offer?.kind === 'offer'
      ? { label: DRAFT_RESUME_BUTTON_LABEL, note: offer.note, onResume: offer.onResume }
      : null);

  const isCubeSource = activeCubeId !== null;
  const setTabLabel = isCubeSource ? 'Active Cube' : DRAFT_MODE_SET_LABEL;
  const selectedSourceHeading =
    activeSourceName !== undefined && activeSourceName.length > 0
      ? activeSourceName
      : isCubeSource
        ? 'Cube Draft'
        : DRAFT_MODE_SET_LABEL;
  const selectedSourceBadge = [activeSourceCode, activeSourceMeta]
    .filter((part): part is string => part !== undefined && part.length > 0)
    .join(' · ');

  const resolvedMode: 'set' | 'chaos' | 'cubes' =
    draftMode === 'chaos' && !canChaos ? 'set' : draftMode === 'cubes' && !canBrowseCubes ? 'set' : draftMode;
  const showModeBar = canChaos || canBrowseCubes;

  return createElement(
    Fragment,
    null,
    createElement(
      'section',
      {
        className: 'mtg-draft-chooser',
        'aria-label': DRAFT_SET_LABEL,
        'data-draft-mode': resolvedMode,
      },
      effectiveResume === null
        ? null
        : createElement(
            'div',
            { className: 'mtg-draft-resume-bar', role: 'group', 'aria-label': 'Resume saved draft' },
            createElement(
              'button',
              {
                type: 'button',
                className: 'mtg-btn mtg-draft__resume-btn',
                'data-variant': 'primary',
                ...(effectiveResume.note === undefined ? {} : { title: effectiveResume.note }),
                onClick: effectiveResume.onResume,
              },
              effectiveResume.label ?? DRAFT_RESUME_BUTTON_LABEL,
            ),
            offer?.kind !== 'offer' && effectiveResume.note !== undefined
              ? createElement('span', { className: 'mtg-draft-resume-bar__note' }, effectiveResume.note)
              : null,
            offer?.kind === 'offer'
              ? savedRunSelect(DRAFT_RESUME_LABEL, [{ value: 'resume', label: offer.note }], offer.onResume)
              : null,
          ),
      showModeBar
        ? createElement(
            'div',
            { className: 'mtg-draft-modes', role: 'group', 'aria-label': 'Draft format' },
            createElement(
              'button',
              {
                type: 'button',
                className: 'mtg-btn',
                'aria-pressed': resolvedMode === 'set',
                onClick: (): void => setDraftMode('set'),
              },
              setTabLabel,
            ),
            canChaos
              ? createElement(
                  'button',
                  {
                    type: 'button',
                    className: 'mtg-btn',
                    'aria-expanded': resolvedMode === 'chaos',
                    'aria-pressed': resolvedMode === 'chaos',
                    onClick: (): void => setDraftMode((cur) => (cur === 'chaos' ? 'set' : 'chaos')),
                  },
                  DRAFT_CHAOS_LABEL,
                )
              : null,
            canBrowseCubes
              ? createElement(
                  'button',
                  {
                    type: 'button',
                    className: 'mtg-btn mtg-draft__cubes-btn',
                    'aria-expanded': resolvedMode === 'cubes',
                    'aria-pressed': resolvedMode === 'cubes',
                    onClick: (): void => setDraftMode((cur) => (cur === 'cubes' ? 'set' : 'cubes')),
                  },
                  DRAFT_CUBES_LABEL,
                )
              : null,
          )
        : null,
      resolvedMode === 'set'
        ? createElement(
            'div',
            { className: 'mtg-playsection mtg-draft-panel', 'data-boxed': 'true' },
            createElement(
              'div',
              { className: 'mtg-draft-panel__head' },
              createElement('h2', { className: 'mtg-draft-panel__title' }, selectedSourceHeading),
              selectedSourceBadge.length > 0
                ? createElement('span', { className: 'mtg-draft-panel__meta' }, selectedSourceBadge)
                : null,
            ),
            createElement(
              'div',
              { className: 'mtg-draft-panel__row' },
              createElement(
                'div',
                { className: 'mtg-draft-panel__actions' },
                createElement(
                  'button',
                  {
                    type: 'button',
                    className: 'mtg-btn',
                    'data-variant': 'primary',
                    ...(confirmNewOverwrite === true ? { 'data-confirming': String(confirmingNew) } : {}),
                    onBlur: () => {
                      if (confirmingNew) setConfirmingNew(false);
                    },
                    onClick: (): void => {
                      if (confirmNewOverwrite === true && !confirmingNew) {
                        setConfirmingNew(true);
                        return;
                      }
                      setConfirmingNew(false);
                      onNew();
                    },
                  },
                  confirmNewOverwrite === true && confirmingNew ? DRAFT_CONFIRM_NEW_LABEL : DRAFT_NEW_LABEL,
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
                activeCubeExploreStem !== undefined && onExploreCubeCards !== undefined
                  ? createElement(
                      'button',
                      {
                        type: 'button',
                        className: 'mtg-btn mtg-draft__explore-cube-btn',
                        onClick: (): void => onExploreCubeCards(activeCubeExploreStem),
                      },
                      CUBE_EXPLORE_CARDS_LABEL,
                    )
                  : null,
              ),
              createElement('span', { className: 'mtg-draft-panel__spec' }, '8-seat pod · 3×15 packs'),
            ),
            onStartSupreme === undefined
              ? null
              : createElement(
                  'div',
                  { className: 'mtg-draft-panel__row mtg-draft-panel__row--sub' },
                  createElement(
                    'div',
                    { className: 'mtg-draft-panel__actions' },
                    createElement(
                      'button',
                      {
                        type: 'button',
                        className: 'mtg-btn',
                        title:
                          '18 fresh packs · pick 2 cards per pack, discard the rest · instant solo draft',
                        onClick: onStartSupreme,
                      },
                      DRAFT_SUPREME_LABEL,
                    ),
                  ),
                  createElement(
                    'span',
                    { className: 'mtg-draft-panel__spec' },
                    '18 fresh packs · pick 2, solo',
                  ),
                ),
          )
        : null,
      after ?? null,
    ),
    resolvedGuide === null
      ? null
      : createElement(SetGuideSheet, {
          guide: resolvedGuide,
          onClose: (): void => setGuideOpen(false),
        }),
    canBrowseCubes && resolvedMode === 'cubes'
      ? createElement(CubeBrowser, {
          activeCubeId,
          ...(onSelectCube === undefined
            ? {}
            : {
                onSelectCube: (cubeId: string): void => {
                  setDraftMode('set');
                  onSelectCube(cubeId);
                },
              }),
          ...(onExploreCubeCards === undefined ? {} : { onExploreCards: onExploreCubeCards }),
          onClose: (): void => setDraftMode('set'),
        })
      : null,
    canChaos && resolvedMode === 'chaos'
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
            createElement('span', { className: 'mtg-chaos-setup__hint' }, 'Pack 1 · Pack 2 · Pack 3'),
          ),
          createElement(
            'div',
            { className: 'mtg-chaos-setup__packs' },
            ...([0, 1, 2] as const).map((slot) =>
              createElement(
                'label',
                { key: slot, className: 'mtg-field mtg-chaos-setup__slot' },
                createElement('span', { className: 'mtg-chaos-setup__label' }, `Pack ${String(slot + 1)}`),
                createElement(OptionSheetSelect, {
                  label: `Pack ${String(slot + 1)} set`,
                  title: `Pack ${String(slot + 1)}`,
                  className: 'mtg-chaos-setup__select',
                  value: packs[slot],
                  options: options.map((opt) => ({ value: opt.stem, label: opt.name })),
                  onChange: (stem: string): void => setPack(slot, stem),
                }),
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
