import { createElement, useEffect, useState, type ReactElement } from 'react';
import { canonicalJson, type Card } from '@mtg/dsl';
import {
  BATTLE_BOX_LANDS,
  BATTLE_BOX_OPENING_HAND_SIZE,
  normalizeQuickEmblems,
  type QuickFormatEmblem,
} from '@mtg/kernel';
import { greedyBot } from '@mtg/sim/bot';
import { strongBot } from '@mtg/sim/strong';
import type { ArtResolver } from '../../lab/art-manifest';
import {
  CompiledBattleBoxSchema,
  dealBattleBoxDecks,
  type BattleBoxPreset,
  type CompiledBattleBox,
} from '../../lab/battle-box';
import { sha256Text } from '../analysis/calibration-read';
import { LiveGame } from './LiveGame';
import { useOpponent } from './opponent';
import { playButton, PlayLanding, type PlayLandingProps } from './PlayLanding';
import { QuickEmblemToggles } from './quick-emblems';
import type { PlayConfig } from './use-session';

export interface BattleBoxRouteProps extends Pick<
  PlayLandingProps,
  'sources' | 'selected' | 'onSource' | 'opponent' | 'onOpponent'
> {
  readonly preset: BattleBoxPreset;
  readonly lands?: readonly Card[];
  readonly initialQuickEmblems?: readonly QuickFormatEmblem[];
  readonly autoStart?: boolean;
  readonly onExitAutoStart?: () => void;
  readonly onExploreCards?: (poolStem: string) => void;
  readonly artFor: ArtResolver;
}

export function buildBattleBoxPlayConfig(
  preset: BattleBoxPreset,
  lands: readonly Card[],
  policy: 'greedy' | 'strong',
  seed: string,
  quickEmblems: readonly QuickFormatEmblem[] = [],
): PlayConfig {
  const decks = dealBattleBoxDecks(preset.cards, seed, ['You', 'Opponent']);
  const normalizedEmblems = normalizeQuickEmblems(quickEmblems);
  return {
    setup: {
      seed,
      decks,
      landStation: lands,
      openingHandSize: BATTLE_BOX_OPENING_HAND_SIZE,
      ...(normalizedEmblems.length > 0 ? { quickEmblems: normalizedEmblems } : {}),
    },
    seats: [
      { kind: 'human', name: 'You' },
      {
        kind: 'bot',
        agent:
          policy === 'strong'
            ? strongBot('Opponent', { ownDeck: decks[1].cards, opponentPool: preset.cards })
            : greedyBot('Opponent'),
      },
    ],
    names: ['You', 'Opponent'],
    viewer: 0,
    botPolicy: policy,
    ...(policy === 'strong' ? { botThinks: true } : {}),
  };
}

export function BattleBoxRoute(props: BattleBoxRouteProps): ReactElement {
  const botPreference = useOpponent();
  const lands = props.lands ?? BATTLE_BOX_LANDS;
  const [quickEmblems, setQuickEmblems] = useState<readonly QuickFormatEmblem[]>(() =>
    normalizeQuickEmblems(props.initialQuickEmblems),
  );
  const [config, setConfig] = useState<PlayConfig | null>(() => {
    if (props.autoStart !== true) return null;
    const seed = `battle-box-${props.preset.id}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    return buildBattleBoxPlayConfig(
      props.preset,
      lands,
      botPreference.kind,
      seed,
      props.initialQuickEmblems ?? [],
    );
  });

  // Switching Battle Box presets resets any active game back to the landing.
  useEffect(() => {
    const initial = normalizeQuickEmblems(props.initialQuickEmblems);
    setQuickEmblems(initial);
    if (props.autoStart === true) {
      const seed = `battle-box-${props.preset.id}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      setConfig(buildBattleBoxPlayConfig(props.preset, lands, botPreference.kind, seed, initial));
    } else {
      setConfig(null);
    }
  }, [props.preset.id, props.autoStart]);

  const start = (): void => {
    const seed = `battle-box-${props.preset.id}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    setConfig(buildBattleBoxPlayConfig(props.preset, lands, botPreference.kind, seed, quickEmblems));
  };

  const bot =
    config === null
      ? createElement(
          'div',
          { className: 'mtg-battle-box-landing' },
          createElement('p', { role: 'status', className: 'mtg-playsection__note' }, props.preset.subtitle),
          createElement('p', { className: 'mtg-playsection__note' }, props.preset.description),
          createElement(
            'p',
            { className: 'mtg-playsection__note' },
            'Rules: 4-card opening hands, spell-only libraries, and 10 outside-the-game lands (5 basics + 5 allied tapped duals) playable once per turn.',
          ),
          createElement(QuickEmblemToggles, {
            emblems: quickEmblems,
            onChange: setQuickEmblems,
            compact: true,
          }),
          createElement(
            'div',
            { className: 'mtg-toolbar' },
            playButton(`Play ${props.preset.name}`, 'primary', start),
            props.onExploreCards === undefined
              ? null
              : playButton('Explore cards', null, () => {
                  props.onExploreCards?.(`pool:battle-box:${props.preset.id}`);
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
            `Back to ${props.preset.name}`,
          ),
        });

  return createElement(PlayLanding, {
    ...props,
    setName: props.preset.name,
    setLabel: 'On-device',
    setKind: 'battle-box',
    format: 'battle-box',
    playing: config !== null,
    facts: { lan: { status: 'unavailable', reason: 'On-device only.' } },
    bot,
    lan: null,
  });
}

export type CompiledBattleBoxState =
  | { readonly status: 'absent' }
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly data: CompiledBattleBox }
  | { readonly status: 'failed'; readonly message: string };

export function useCompiledBattleBoxState(url: string | undefined): CompiledBattleBoxState {
  const [state, setState] = useState<CompiledBattleBoxState>(() =>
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
        const parsed = CompiledBattleBoxSchema.parse(await response.json());
        for (const preset of parsed.presets) {
          const digest = await sha256Text(canonicalJson(preset.cards));
          if (preset.contentCode !== `battle-box-${digest}`) {
            throw new Error(`Compiled Battle Box digest mismatch for ${preset.id}`);
          }
        }
        if (!controller.signal.aborted) setState({ status: 'ready', data: parsed });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          console.warn('Compiled Battle Box could not be loaded', error);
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

export function useCompiledBattleBox(url: string | undefined): CompiledBattleBox | null {
  const state = useCompiledBattleBoxState(url);
  return state.status === 'ready' ? state.data : null;
}
