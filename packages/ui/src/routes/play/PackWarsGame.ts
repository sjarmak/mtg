/**
 * Pack Wars (Mini-Master): 1 booster + 3 of each basic land (30 cards) straight
 * into a live game vs Strong Bot in one tap.
 */
import { createElement, Fragment, useEffect, useMemo, useState } from 'react';
import type { ReactElement } from 'react';
import type { PackCollation } from '@mtg/deckbuild';
import type { Card } from '@mtg/dsl';
import type { QuickFormatEmblem } from '@mtg/kernel';
import { gameplayReport } from '../../net/gameplay';
import { LiveGame } from './LiveGame';
import { playButton } from './PlayLanding';
import { dealPackWarsGame } from './deal';
import type { PositionArt } from './position';
import { newSeed } from './seed';

export const PACK_WARS_REMATCH_LABEL = 'New Pack Wars';
export const PACK_WARS_BACK_LABEL = 'Back to Sealed';

export interface PackWarsGameProps {
  readonly set: readonly Card[];
  readonly seed?: string;
  readonly collation?: PackCollation;
  readonly quickEmblems?: readonly QuickFormatEmblem[];
  readonly artFor?: PositionArt;
  readonly onPlayingChange?: (playing: boolean) => void;
  readonly onBack?: () => void;
}

export function PackWarsGame(props: PackWarsGameProps): ReactElement {
  const [seed, setSeed] = useState<string>(() => props.seed ?? newSeed('lab/pack-wars'));
  const { onPlayingChange } = props;

  useEffect(() => {
    onPlayingChange?.(true);
    return () => {
      onPlayingChange?.(false);
    };
  }, [onPlayingChange]);

  const dealt = useMemo(
    () =>
      dealPackWarsGame(props.set, {
        seed,
        opponent: 'strong',
        ...(props.collation === undefined ? {} : { collation: props.collation }),
        ...(props.quickEmblems === undefined ? {} : { quickEmblems: props.quickEmblems }),
      }),
    [props.set, props.collation, props.quickEmblems, seed],
  );

  return createElement(LiveGame, {
    key: seed,
    config: dealt.config,
    report: gameplayReport('sealed'),
    gameUtilities: createElement(
      Fragment,
      null,
      playButton(PACK_WARS_REMATCH_LABEL, null, () => {
        setSeed(newSeed('lab/pack-wars'));
      }),
      props.onBack === undefined ? null : playButton(PACK_WARS_BACK_LABEL, null, props.onBack),
    ),
    ...(props.artFor === undefined ? {} : { artFor: props.artFor }),
  });
}
