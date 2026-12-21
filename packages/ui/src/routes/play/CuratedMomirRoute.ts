import { createElement, useEffect, useState, type ReactElement } from 'react';
import { canonicalJson } from '@mtg/dsl';
import { normalizeQuickEmblems, type QuickFormatEmblem } from '@mtg/kernel';
import { greedyBot } from '@mtg/sim/bot';
import { strongBot } from '@mtg/sim/strong';
import type { ArtResolver } from '../../lab/art-manifest';
import { CompiledMomirSchema, type CompiledMomir, type MomirVariant } from '../../lab/compiled-momir';
import { MOMIR_DECK } from '../../lab/curated-momir';
import type { Card } from '@mtg/dsl';
import { sha256Text } from '../analysis/calibration-read';
import { LiveGame } from './LiveGame';
import { useOpponent } from './opponent';
import { playButton, PlayLanding, type PlayLandingProps } from './PlayLanding';
import { QuickEmblemToggles } from './quick-emblems';
import type { PlayConfig } from './use-session';

const VARIANT_LABELS: Readonly<Record<MomirVariant, string>> = {
  momir: 'Momir',
  mojho: 'MoJho',
  mojhosto: 'MoJhoSto',
};

function variantDescription(
  variant: MomirVariant,
  creatures: number,
  spells: number,
  equipment: number,
): string {
  const fmt = (n: number): string => n.toLocaleString('en-US');
  switch (variant) {
    case 'momir':
      return `Momir Vig avatar (${fmt(creatures)} creatures).`;
    case 'mojho':
      return `Momir (${fmt(creatures)} creatures) + Jhoira ({3}, discard: pick 1 of 3 from ${fmt(spells)} instants & sorceries).`;
    case 'mojhosto':
      return `Momir (${fmt(creatures)} creatures) + Jhoira (${fmt(spells)} instants & sorceries) + Stonehewer (${fmt(equipment)} Equipment auto-attached).`;
  }
}

export function CuratedMomirRoute(
  props: Pick<PlayLandingProps, 'sources' | 'selected' | 'onSource' | 'opponent' | 'onOpponent'> & {
    readonly cards: readonly Card[];
    readonly jhoiraCards?: readonly Card[];
    readonly stonehewerCards?: readonly Card[];
    readonly name: string;
    readonly kind: 'compiled-momir';
    readonly note?: string | null;
    readonly initialVariant?: MomirVariant;
    readonly initialQuickEmblems?: readonly QuickFormatEmblem[];
    readonly autoStart?: boolean;
    readonly onExitAutoStart?: () => void;
    readonly onExploreCards?: (poolStem: string) => void;
    readonly artFor: ArtResolver;
  },
): ReactElement {
  const botPreference = useOpponent();
  const hasJhoira = (props.jhoiraCards?.length ?? 0) > 0;
  const hasStonehewer = hasJhoira && (props.stonehewerCards?.length ?? 0) > 0;
  const [variant, setVariant] = useState<MomirVariant>(props.initialVariant ?? 'momir');
  const [quickEmblems, setQuickEmblems] = useState<readonly QuickFormatEmblem[]>(() =>
    normalizeQuickEmblems(props.initialQuickEmblems),
  );
  const activeVariant: MomirVariant =
    variant === 'mojhosto' && !hasStonehewer
      ? hasJhoira
        ? 'mojho'
        : 'momir'
      : variant === 'mojho' && !hasJhoira
        ? 'momir'
        : variant;

  const buildConfig = (
    chosenVariant: MomirVariant,
    chosenEmblems: readonly QuickFormatEmblem[] = quickEmblems,
  ): PlayConfig => {
    const policy = botPreference.kind;
    const normalizedEmblems = normalizeQuickEmblems(chosenEmblems);
    return {
      setup: {
        seed: `${chosenVariant}-${Date.now()}-${Math.random()}`,
        decks: [
          { name: 'You', cards: MOMIR_DECK },
          { name: 'Opponent', cards: MOMIR_DECK },
        ],
        momirPool: props.cards,
        ...(chosenVariant !== 'momir' && props.jhoiraCards !== undefined
          ? { jhoiraPool: props.jhoiraCards }
          : {}),
        ...(chosenVariant === 'mojhosto' && props.stonehewerCards !== undefined
          ? { stonehewerPool: props.stonehewerCards }
          : {}),
        ...(normalizedEmblems.length > 0 ? { quickEmblems: normalizedEmblems } : {}),
      },
      seats: [
        { kind: 'human', name: 'You' },
        {
          kind: 'bot',
          agent:
            policy === 'strong'
              ? strongBot('Opponent', { ownDeck: MOMIR_DECK, opponentPool: MOMIR_DECK })
              : greedyBot('Opponent'),
        },
      ],
      names: ['You', 'Opponent'],
      viewer: 0,
      botPolicy: policy,
      ...(policy === 'strong' ? { botThinks: true } : {}),
    };
  };

  const [config, setConfig] = useState<PlayConfig | null>(() =>
    props.autoStart === true ? buildConfig(activeVariant) : null,
  );

  const start = () => {
    setConfig(buildConfig(activeVariant));
  };

  const variants: readonly MomirVariant[] = hasStonehewer
    ? ['momir', 'mojho', 'mojhosto']
    : hasJhoira
      ? ['momir', 'mojho']
      : ['momir'];
  const playLabel = variants.length > 1 ? `Play ${VARIANT_LABELS[activeVariant]}` : `Play ${props.name}`;

  const bot =
    config === null
      ? createElement(
          'div',
          { className: 'mtg-momir-setup' },
          variants.length > 1
            ? createElement(
                'div',
                {
                  className: 'mtg-momir-variants',
                  role: 'group',
                  'aria-label': 'Vanguard preset',
                },
                ...variants.map((option) =>
                  createElement(
                    'button',
                    {
                      key: option,
                      type: 'button',
                      className: 'mtg-btn mtg-momir-variants__btn',
                      'aria-pressed': activeVariant === option,
                      ...(activeVariant === option ? { 'data-variant': 'primary' } : {}),
                      onClick: (): void => setVariant(option),
                    },
                    VARIANT_LABELS[option],
                  ),
                ),
              )
            : null,
          variants.length > 1
            ? createElement(
                'p',
                { className: 'mtg-playsection__note' },
                variantDescription(
                  activeVariant,
                  props.cards.length,
                  props.jhoiraCards?.length ?? 0,
                  props.stonehewerCards?.length ?? 0,
                ),
              )
            : null,
          props.note
            ? createElement('p', { role: 'note', className: 'mtg-playsection__note' }, props.note)
            : null,
          createElement(QuickEmblemToggles, {
            emblems: quickEmblems,
            onChange: setQuickEmblems,
            compact: true,
          }),
          createElement(
            'div',
            { className: 'mtg-toolbar' },
            playButton(playLabel, 'primary', start),
            props.onExploreCards === undefined
              ? null
              : playButton(`Explore ${VARIANT_LABELS[activeVariant]} cards`, null, () => {
                  props.onExploreCards?.(`pool:${activeVariant}`);
                }),
          ),
        )
      : createElement(LiveGame, {
          config,
          artFor: props.artFor,
          report: null,
          toolbar: createElement(
            'button',
            {
              type: 'button',
              className: 'mtg-btn',
              onClick: () => {
                setConfig(null);
                props.onExitAutoStart?.();
              },
            },
            `Back to ${VARIANT_LABELS[activeVariant]}`,
          ),
        });
  return createElement(PlayLanding, {
    ...props,
    setName: props.name,
    setLabel: 'On-device',
    setKind: props.kind,
    format: 'momir',
    playing: config !== null,
    facts: { lan: { status: 'unavailable', reason: 'On-device only.' } },
    bot,
    lan: null,
  });
}

export type CompiledMomirState =
  | { readonly status: 'absent' }
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly data: CompiledMomir }
  | { readonly status: 'failed'; readonly message: string };

export function useCompiledMomirState(url: string | undefined): CompiledMomirState {
  const [state, setState] = useState<CompiledMomirState>(() =>
    url === undefined ? { status: 'absent' } : { status: 'loading' },
  );
  useEffect(() => {
    if (url === undefined) {
      setState({ status: 'absent' });
      return undefined;
    }
    setState({ status: 'loading' });
    const controller = new AbortController();
    void fetch(url, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) {
          if (!controller.signal.aborted) setState({ status: 'absent' });
          return;
        }
        const parsed = CompiledMomirSchema.parse(await response.json());
        const digest = await sha256Text(canonicalJson(parsed.cards));
        if (parsed.contentCode !== `momir-${digest}`)
          throw new Error('Compiled Momir pool digest does not match');
        if (!controller.signal.aborted) setState({ status: 'ready', data: parsed });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          console.warn('Compiled Momir could not be loaded', error);
          setState({
            status: 'failed',
            message: error instanceof Error ? error.message : String(error),
          });
        }
      });
    return () => controller.abort();
  }, [url]);
  return state;
}

export function useCompiledMomir(url: string | undefined): CompiledMomir | null {
  const state = useCompiledMomirState(url);
  return state.status === 'ready' ? state.data : null;
}
