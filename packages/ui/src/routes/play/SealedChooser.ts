import { createElement } from 'react';
import type { ReactElement } from 'react';
import { playBlurb, playButton, playSection, savedRunSelect } from './PlayLanding';

export const PLAY_SEALED_LABEL = 'Sealed';
export const PLAY_GENERATE_LABEL = 'New sealed';
export const PLAY_PACK_WARS_LABEL = 'Pack Wars';
export const PLAY_RESUME_LABEL = 'Saved sealed pools';

export function resumeNote(poolSize: number, chosenCount: number): string {
  return `${String(chosenCount)} of ${String(poolSize)} cards cut`;
}

export type SealedOffer =
  | { readonly kind: 'offer'; readonly note: string; readonly onResume: () => void }
  | { readonly kind: 'none' };

export interface SealedChooserProps {
  readonly problem?: string;
  readonly offer?: SealedOffer;
  readonly onGenerate: () => void;
  readonly onPackWars?: () => void;
  readonly after?: ReactElement | null;
}

export function SealedChooser({
  problem,
  offer,
  onGenerate,
  onPackWars,
  after,
}: SealedChooserProps): ReactElement {
  if (problem !== undefined)
    return playSection({ label: PLAY_SEALED_LABEL, titled: true, boxed: true }, playBlurb(problem));
  return createElement(
    'section',
    { className: 'mtg-toolbar mtg-sealed-chooser', 'aria-label': PLAY_SEALED_LABEL },
    playButton(PLAY_GENERATE_LABEL, 'primary', onGenerate),
    onPackWars === undefined
      ? null
      : createElement(
          'button',
          {
            type: 'button',
            className: 'mtg-btn',
            title: 'Open 1 booster + 3 of each basic land (30 cards) and play vs Strong Bot',
            onClick: onPackWars,
          },
          PLAY_PACK_WARS_LABEL,
        ),
    offer?.kind === 'offer'
      ? savedRunSelect(PLAY_RESUME_LABEL, [{ value: 'resume', label: offer.note }], offer.onResume)
      : null,
    after ?? null,
  );
}
