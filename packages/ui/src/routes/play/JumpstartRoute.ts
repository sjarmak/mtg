/**
 * Native Jumpstart Two-Pack Mashup setup and play route (`#/play/jumpstart`).
 *
 * Lets players choose any two 20-card themed half-decks (or hit "Randomize Both"),
 * toggle optional Quick Format Emblems, inspect the combined 40-card deck, and
 * launch immediately offline against the Strong Bot.
 */
import { createElement as h, Fragment, useEffect, useMemo, useState } from 'react';
import type { ReactElement } from 'react';
import { normalizeQuickEmblems, type QuickFormatEmblem } from '@mtg/kernel';
import { withArtMapFallback, type ArtResolver } from '../../lab/art-manifest';
import {
  combineJumpstartPacks,
  JUMPSTART_BUNDLE,
  JUMPSTART_PACKS,
  JUMPSTART_SET_CODE,
  jumpstartArtById,
  jumpstartArtByName,
  pickBotJumpstartPacks,
  pickRandomJumpstartPacks,
  resolveJumpstartPack,
  type CombinedJumpstartDeck,
  type JumpstartPack,
} from '../../lab/jumpstart';
import { deckColorPips } from '../deck/DeckCard';
import { LiveGame } from './LiveGame';
import { dealJumpstartGame } from './deal';
import { createFreshSeed } from './play-library-history';
import { QuickEmblemToggles } from './quick-emblems';
import { newSeed } from './seed';
import type { PlayConfig } from './use-session';

export const JUMPSTART_HEADING = 'Jumpstart Two-Pack Mashup';
export const JUMPSTART_RANDOMIZE_LABEL = 'Randomize Both';
export const JUMPSTART_PLAY_LABEL = 'Play Jumpstart Mashup';
export const JUMPSTART_BACK_LABEL = 'Back to Jumpstart';
export const JUMPSTART_REMATCH_LABEL = 'Randomize Rematch';

export interface JumpstartMatchLaunch {
  readonly pack1Id: string;
  readonly pack2Id: string;
  readonly botPack1Id: string;
  readonly botPack2Id: string;
  readonly seed: string;
  readonly quickEmblems: readonly QuickFormatEmblem[];
}

export interface JumpstartRouteProps {
  readonly initialPack1Id?: string;
  readonly initialPack2Id?: string;
  readonly initialBotPack1Id?: string;
  readonly initialBotPack2Id?: string;
  readonly initialQuickEmblems?: readonly QuickFormatEmblem[];
  readonly seed?: string;
  readonly autoStart?: boolean;
  readonly artFor?: ArtResolver;
  readonly onExitAutoStart?: () => void;
  readonly onBackToLibrary?: () => void;
  readonly onStartMatch?: (launch: JumpstartMatchLaunch) => void;
}

function safePackId(candidate: string | undefined, fallback: string): string {
  if (candidate === undefined || candidate.length === 0) return fallback;
  try {
    return resolveJumpstartPack(candidate).id;
  } catch {
    return fallback;
  }
}

export function buildJumpstartPlayConfig(options: {
  readonly pack1Id: string;
  readonly pack2Id: string;
  readonly botPack1Id?: string;
  readonly botPack2Id?: string;
  readonly seed: string;
  readonly quickEmblems?: readonly QuickFormatEmblem[];
}): PlayConfig {
  const dealt = dealJumpstartGame({
    pack1Id: options.pack1Id,
    pack2Id: options.pack2Id,
    ...(options.botPack1Id === undefined ? {} : { botPack1Id: options.botPack1Id }),
    ...(options.botPack2Id === undefined ? {} : { botPack2Id: options.botPack2Id }),
    seed: options.seed,
    opponent: 'strong',
    ...(options.quickEmblems === undefined ? {} : { quickEmblems: options.quickEmblems }),
  });
  return dealt.config;
}

function packPreviewArt(pack: JumpstartPack, artFor: ArtResolver): string | null {
  const cardByName = new Map(JUMPSTART_BUNDLE.cards.map((card) => [card.name, card]));
  for (const name of pack.keyCards) {
    const card = cardByName.get(name);
    if (card === undefined) continue;
    const art = artFor(card);
    if (art !== null && art.src.length > 0) return art.src;
  }
  return null;
}

function renderPackColumn(
  label: string,
  selectedId: string,
  onSelect: (packId: string) => void,
  artFor: ArtResolver,
): ReactElement {
  return h(
    'section',
    { className: 'mtg-jumpstart__column', 'aria-label': label },
    h(
      'div',
      { className: 'mtg-jumpstart__column-head' },
      h('h2', { className: 'mtg-jumpstart__column-title' }, label),
      h('span', { className: 'mtg-lib-tag' }, resolveJumpstartPack(selectedId).name),
    ),
    h(
      'div',
      {
        className: 'mtg-jumpstart__pack-grid',
        role: 'group',
        'aria-label': `${label} themes`,
      },
      ...JUMPSTART_PACKS.map((pack) => {
        const active = pack.id === selectedId;
        const artSrc = packPreviewArt(pack, artFor);
        return h(
          'button',
          {
            key: `${label}-${pack.id}`,
            type: 'button',
            className: 'mtg-btn mtg-jumpstart__pack-btn',
            'aria-pressed': active,
            'aria-label': `${label}: ${pack.name}`,
            ...(active ? { 'data-variant': 'primary' } : {}),
            onClick: () => onSelect(pack.id),
          },
          artSrc !== null
            ? h('img', {
                className: 'mtg-jumpstart__pack-thumb',
                src: artSrc,
                alt: '',
                'aria-hidden': 'true',
                loading: 'lazy',
              })
            : null,
          h(
            'div',
            { className: 'mtg-jumpstart__pack-meta' },
            h(
              'div',
              { className: 'mtg-jumpstart__pack-top' },
              h('strong', { className: 'mtg-jumpstart__pack-name' }, pack.name),
              deckColorPips(pack.colors),
            ),
            h('span', { className: 'mtg-jumpstart__pack-style' }, `${pack.style} · 20 cards`),
          ),
        );
      }),
    ),
  );
}

function renderCombinedPreview(combined: CombinedJumpstartDeck): ReactElement {
  return h(
    'section',
    { className: 'mtg-jumpstart__preview', 'aria-label': 'Combined 40-card deck preview' },
    h(
      'div',
      { className: 'mtg-jumpstart__preview-head' },
      h(
        'div',
        { className: 'mtg-jumpstart__preview-titles' },
        h('h2', { className: 'mtg-jumpstart__preview-title' }, combined.name),
        h(
          'span',
          { className: 'mtg-jumpstart__preview-meta' },
          `${String(combined.cards.length)} cards · ${String(combined.spellCount)} spells · ${String(combined.landCount)} lands`,
        ),
      ),
      deckColorPips(combined.colors),
    ),
    h(
      'ul',
      { className: 'mtg-jumpstart__slot-list' },
      ...combined.slots.map((slot) =>
        h(
          'li',
          { key: `${slot.name}-${slot.category}`, className: 'mtg-jumpstart__slot' },
          h('span', { className: 'mtg-jumpstart__slot-count' }, `${String(slot.count)}×`),
          h('span', { className: 'mtg-jumpstart__slot-name' }, slot.name),
          h('span', { className: 'mtg-jumpstart__slot-cat' }, slot.category),
        ),
      ),
    ),
  );
}

export function JumpstartRoute(props: JumpstartRouteProps): ReactElement {
  const defaultPack1 = JUMPSTART_PACKS[0]!.id;
  const defaultPack2 = JUMPSTART_PACKS[2]!.id;

  const [pack1Id, setPack1Id] = useState<string>(() => safePackId(props.initialPack1Id, defaultPack1));
  const [pack2Id, setPack2Id] = useState<string>(() => safePackId(props.initialPack2Id, defaultPack2));
  const [quickEmblems, setQuickEmblems] = useState<readonly QuickFormatEmblem[]>(() =>
    normalizeQuickEmblems(props.initialQuickEmblems),
  );
  const [config, setConfig] = useState<PlayConfig | null>(() => {
    if (props.autoStart !== true) return null;
    const p1 = safePackId(props.initialPack1Id, defaultPack1);
    const p2 = safePackId(props.initialPack2Id, defaultPack2);
    const seed = props.seed ?? newSeed('jumpstart');
    const [b1, b2] =
      props.initialBotPack1Id !== undefined && props.initialBotPack2Id !== undefined
        ? [
            safePackId(props.initialBotPack1Id, JUMPSTART_PACKS[4]!.id),
            safePackId(props.initialBotPack2Id, JUMPSTART_PACKS[7]!.id),
          ]
        : pickBotJumpstartPacks(seed, [p1, p2]).map((pack) => pack.id);
    return buildJumpstartPlayConfig({
      pack1Id: p1,
      pack2Id: p2,
      botPack1Id: b1!,
      botPack2Id: b2!,
      seed,
      quickEmblems: normalizeQuickEmblems(props.initialQuickEmblems),
    });
  });

  useEffect(() => {
    const p1 = safePackId(props.initialPack1Id, defaultPack1);
    const p2 = safePackId(props.initialPack2Id, defaultPack2);
    const emblems = normalizeQuickEmblems(props.initialQuickEmblems);
    setPack1Id(p1);
    setPack2Id(p2);
    setQuickEmblems(emblems);
    if (props.autoStart === true) {
      const seed = props.seed ?? newSeed('jumpstart');
      const [b1, b2] =
        props.initialBotPack1Id !== undefined && props.initialBotPack2Id !== undefined
          ? [
              safePackId(props.initialBotPack1Id, JUMPSTART_PACKS[4]!.id),
              safePackId(props.initialBotPack2Id, JUMPSTART_PACKS[7]!.id),
            ]
          : pickBotJumpstartPacks(seed, [p1, p2]).map((pack) => pack.id);
      setConfig(
        buildJumpstartPlayConfig({
          pack1Id: p1,
          pack2Id: p2,
          botPack1Id: b1!,
          botPack2Id: b2!,
          seed,
          quickEmblems: emblems,
        }),
      );
    } else {
      setConfig(null);
    }
  }, [
    props.initialPack1Id,
    props.initialPack2Id,
    props.initialBotPack1Id,
    props.initialBotPack2Id,
    props.seed,
    props.autoStart,
    defaultPack1,
    defaultPack2,
  ]);

  const jumpstartArtFor = useMemo(
    () =>
      withArtMapFallback(props.artFor ?? (() => null), jumpstartArtById(), 'official', jumpstartArtByName()),
    [props.artFor],
  );

  const combined = useMemo(() => combineJumpstartPacks(pack1Id, pack2Id), [pack1Id, pack2Id]);

  const randomizeBoth = (): void => {
    const [next1, next2] = pickRandomJumpstartPacks(createFreshSeed('jumpstart-pick'), [pack1Id, pack2Id]);
    setPack1Id(next1.id);
    setPack2Id(next2.id);
  };

  const launchMatch = (p1: string, p2: string, emblems: readonly QuickFormatEmblem[]): void => {
    const seed = createFreshSeed('jumpstart');
    const [bot1, bot2] = pickBotJumpstartPacks(seed, [p1, p2]);
    const normalized = normalizeQuickEmblems(emblems);
    const nextConfig = buildJumpstartPlayConfig({
      pack1Id: p1,
      pack2Id: p2,
      botPack1Id: bot1.id,
      botPack2Id: bot2.id,
      seed,
      quickEmblems: normalized,
    });
    setConfig(nextConfig);
    props.onStartMatch?.({
      pack1Id: p1,
      pack2Id: p2,
      botPack1Id: bot1.id,
      botPack2Id: bot2.id,
      seed,
      quickEmblems: normalized,
    });
  };

  if (config !== null) {
    return h(LiveGame, {
      key: config.setup.seed,
      config,
      report: null,
      setCode: JUMPSTART_SET_CODE,
      format: 'jumpstart',
      artFor: jumpstartArtFor,
      toolbar: h(
        'button',
        {
          type: 'button',
          className: 'mtg-btn',
          onClick: () => {
            setConfig(null);
            props.onExitAutoStart?.();
          },
        },
        JUMPSTART_BACK_LABEL,
      ),
      gameUtilities: h(
        Fragment,
        null,
        h(
          'button',
          {
            type: 'button',
            className: 'mtg-btn',
            onClick: () => {
              const [next1, next2] = pickRandomJumpstartPacks(createFreshSeed('jumpstart-rematch'), [
                pack1Id,
                pack2Id,
              ]);
              setPack1Id(next1.id);
              setPack2Id(next2.id);
              launchMatch(next1.id, next2.id, quickEmblems);
            },
          },
          JUMPSTART_REMATCH_LABEL,
        ),
        props.onBackToLibrary === undefined
          ? null
          : h(
              'button',
              {
                type: 'button',
                className: 'mtg-btn',
                onClick: props.onBackToLibrary,
              },
              'Back to Browse',
            ),
      ),
    });
  }

  return h(
    'div',
    { className: 'mtg-jumpstart' },
    h(
      'header',
      { className: 'mtg-jumpstart__head' },
      h(
        'div',
        { className: 'mtg-jumpstart__titles' },
        h('h1', { className: 'mtg-jumpstart__title' }, JUMPSTART_HEADING),
        h(
          'p',
          { className: 'mtg-jumpstart__subtitle' },
          'Pick two 20-card themed half-decks (or hit Randomize Both) to shuffle into a 40-card deck against Strong Bot.',
        ),
      ),
      h(
        'div',
        { className: 'mtg-jumpstart__head-actions' },
        h(
          'button',
          {
            type: 'button',
            className: 'mtg-btn',
            onClick: randomizeBoth,
          },
          JUMPSTART_RANDOMIZE_LABEL,
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'mtg-btn',
            'data-variant': 'primary',
            onClick: () => launchMatch(pack1Id, pack2Id, quickEmblems),
          },
          JUMPSTART_PLAY_LABEL,
        ),
        props.onBackToLibrary === undefined
          ? null
          : h(
              'button',
              {
                type: 'button',
                className: 'mtg-btn',
                onClick: props.onBackToLibrary,
              },
              'Back to Browse',
            ),
      ),
    ),
    h(
      'div',
      { className: 'mtg-jumpstart__emblems' },
      h(QuickEmblemToggles, {
        emblems: quickEmblems,
        onChange: setQuickEmblems,
        compact: true,
      }),
    ),
    h(
      'div',
      { className: 'mtg-jumpstart__pickers' },
      renderPackColumn('Pack 1', pack1Id, setPack1Id, jumpstartArtFor),
      renderPackColumn('Pack 2', pack2Id, setPack2Id, jumpstartArtFor),
    ),
    renderCombinedPreview(combined),
  );
}
