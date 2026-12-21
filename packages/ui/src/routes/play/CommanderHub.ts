/**
 * Explorable Card-Art Commander Hub helpers and inline sheets.
 *
 * Keeps card-art resolution, 100-card deck grouping, mana-curve stats,
 * opponent chooser sheet, and decklist + `ReadCard` inspection sheet modular
 * so `LocalCommander.ts` stays focused on route state and match launch.
 */
import { createElement as h, Fragment, useMemo, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { COLORS, type Card, type Color } from '@mtg/dsl';
import { colorsToIdentity, framePair } from '../../card/identity';
import { setIconHref } from '../../card/set-icon';
import { resolveCardArt, type ArtResolver } from '../../lab/art-manifest';
import type { CommanderTable } from '../../lab/commander-table';
import { cardManaValue, curveFrom } from '../deck/build';
import type { CurveStep } from '../deck/build';
import { curveStrip } from '../deck/CurveStrip';
import { deckColorPips } from '../deck/DeckCard';
import { useDismissable } from './dismiss';
import type { ContainerNode } from './focus';
import { ReadCard } from './full-view';

export type CommanderDeckEntry = CommanderTable['decks'][number];

export type CommanderDeckGroupName =
  'Commander' | 'Creatures' | 'Instants & Sorceries' | 'Artifacts & Enchantments' | 'Lands';

export interface CommanderDeckSlot {
  readonly card: Card;
  readonly count: number;
  readonly detail: string;
}

export interface CommanderDeckGroup {
  readonly name: CommanderDeckGroupName;
  readonly count: number;
  readonly slots: readonly CommanderDeckSlot[];
}

export interface CommanderDeckStats {
  readonly totalCards: number;
  readonly creatureCount: number;
  readonly nonCreatureSpellCount: number;
  readonly spellCount: number;
  readonly landCount: number;
  readonly curveSteps: readonly CurveStep[];
}

const GROUP_ORDER: readonly CommanderDeckGroupName[] = [
  'Commander',
  'Creatures',
  'Instants & Sorceries',
  'Artifacts & Enchantments',
  'Lands',
];

export function commanderDeckTitle(card: Card, deckName: string): string {
  const comma = card.name.indexOf(',');
  const short = comma > 0 ? card.name.slice(0, comma).trim() : card.name;
  return deckName === card.name ? short : deckName;
}

export function commanderOptionLabel(card: Card, title: string): string {
  const prefix = `${title},`;
  if (card.name.startsWith(prefix)) return card.name.slice(prefix.length).trim();
  return card.name;
}

export function commanderKindLabel(card: Card): string {
  return card.kind.charAt(0).toUpperCase() + card.kind.slice(1);
}

export function commanderDeckColors(active: Card, fallbackCommander: Card): readonly Color[] {
  return active.colors.length > 0 ? active.colors : fallbackCommander.colors;
}

export function deckColorAttributes(colors: readonly string[]): Record<string, string> {
  const valid = COLORS.filter((color) => colors.includes(color));
  const identity = colorsToIdentity(valid);
  const attrs: Record<string, string> = { 'data-identity': identity };
  if (valid.length === 2) {
    const pair = framePair(valid.join(''), null);
    if (pair !== undefined) attrs['data-frame-pair'] = pair;
  } else if (valid.length >= 3) {
    attrs['data-colors'] = valid.join('').toLowerCase();
  }
  return attrs;
}

export function resolveCommanderHeroArt(
  artFor: ArtResolver,
  active: Card,
  fallbackCommander: Card,
  tableArt: Readonly<Record<string, string>> | undefined,
  failedUrls: ReadonlySet<string>,
): string | null {
  const candidates: (string | undefined)[] = [
    resolveCardArt(artFor, active)?.src,
    active.id === fallbackCommander.id ? undefined : resolveCardArt(artFor, fallbackCommander)?.src,
    tableArt?.[active.id],
    active.id === fallbackCommander.id ? undefined : tableArt?.[fallbackCommander.id],
  ];
  for (const src of candidates) {
    if (src !== undefined && src.length > 0 && !failedUrls.has(src)) return src;
  }
  return null;
}

function groupForCard(card: Card): Exclude<CommanderDeckGroupName, 'Commander'> {
  if (card.kind === 'creature') return 'Creatures';
  if (card.kind === 'instant' || card.kind === 'sorcery') return 'Instants & Sorceries';
  if (card.kind === 'land') return 'Lands';
  return 'Artifacts & Enchantments';
}

function slotDetail(card: Card): string {
  const kind = commanderKindLabel(card);
  return card.kind === 'land' ? kind : `${kind} · MV ${String(cardManaValue(card))}`;
}

export function groupCommanderDeckCards(
  activeCommander: Card,
  cards: readonly Card[],
): readonly CommanderDeckGroup[] {
  const buckets = new Map<CommanderDeckGroupName, Map<string, CommanderDeckSlot>>();
  for (const name of GROUP_ORDER) buckets.set(name, new Map());

  buckets.get('Commander')!.set(activeCommander.name, {
    card: activeCommander,
    count: 1,
    detail: slotDetail(activeCommander),
  });

  for (const card of cards) {
    const groupName = groupForCard(card);
    const bucket = buckets.get(groupName)!;
    const existing = bucket.get(card.name);
    if (existing !== undefined) {
      bucket.set(card.name, { ...existing, count: existing.count + 1 });
    } else {
      bucket.set(card.name, { card, count: 1, detail: slotDetail(card) });
    }
  }

  return GROUP_ORDER.flatMap((name): readonly CommanderDeckGroup[] => {
    const rawSlots = [...buckets.get(name)!.values()];
    if (rawSlots.length === 0) return [];
    const sorted =
      name === 'Lands'
        ? rawSlots.sort((a, b) => a.card.name.localeCompare(b.card.name))
        : rawSlots.sort((a, b) => {
            const mvDiff = cardManaValue(a.card) - cardManaValue(b.card);
            return mvDiff !== 0 ? mvDiff : a.card.name.localeCompare(b.card.name);
          });
    const count = sorted.reduce((sum, slot) => sum + slot.count, 0);
    return [{ name, count, slots: sorted }];
  });
}

export function computeCommanderDeckStats(activeCommander: Card, cards: readonly Card[]): CommanderDeckStats {
  const all = [activeCommander, ...cards];
  let creatureCount = 0;
  let nonCreatureSpellCount = 0;
  let landCount = 0;
  const spellEntries: { manaValue: number; cards: number }[] = [];

  for (const card of all) {
    if (card.kind === 'land') {
      landCount += 1;
    } else {
      if (card.kind === 'creature') creatureCount += 1;
      else nonCreatureSpellCount += 1;
      spellEntries.push({ manaValue: cardManaValue(card), cards: 1 });
    }
  }

  return {
    totalCards: all.length,
    creatureCount,
    nonCreatureSpellCount,
    spellCount: creatureCount + nonCreatureSpellCount,
    landCount,
    curveSteps: curveFrom(spellEntries),
  };
}

export function pickRandomOpponent(
  decks: readonly CommanderDeckEntry[],
  playerDeckId: string,
  random: () => number = Math.random,
): CommanderDeckEntry {
  const candidates = decks.filter((entry) => entry.id !== playerDeckId);
  if (candidates.length === 0) return decks[0]!;
  const index = Math.min(candidates.length - 1, Math.max(0, Math.floor(random() * candidates.length)));
  return candidates[index]!;
}

export function filterCommanderDecks(
  decks: readonly CommanderDeckEntry[],
  query: string,
  colorFilter: Color | null,
  setCode: string,
): readonly CommanderDeckEntry[] {
  const q = query.trim().toLocaleLowerCase();
  const tokens = q.length > 0 ? q.split(/\s+/u).filter((token) => token.length > 0) : [];
  return decks.filter((entry) => {
    if (colorFilter !== null) {
      const leaders = [entry.commander, ...entry.alternativeCommanders];
      const matchesColor = leaders.some((card) => card.colors.includes(colorFilter));
      if (!matchesColor) return false;
    }
    if (tokens.length > 0) {
      const haystack = [
        entry.name,
        entry.commander.name,
        ...entry.alternativeCommanders.map((card) => card.name),
        setCode,
      ]
        .join(' ')
        .toLocaleLowerCase();
      if (!tokens.every((token) => haystack.includes(token))) return false;
    }
    return true;
  });
}

function deckMonogram(title: string, setCode: string): string {
  const cleaned = setCode.trim();
  if (cleaned.length > 0 && cleaned.length <= 4) return cleaned.toUpperCase();
  return title
    .split(/\s+/u)
    .slice(0, 2)
    .map((word) => word[0] ?? '')
    .join('')
    .toUpperCase();
}

export interface CommanderOpponentSheetProps {
  readonly playerDeck: CommanderDeckEntry;
  readonly playerCommander: Card;
  readonly candidates: readonly CommanderDeckEntry[];
  readonly setCode: string;
  readonly artFor: ArtResolver;
  readonly tableArt?: Readonly<Record<string, string>>;
  readonly failedArt: ReadonlySet<string>;
  readonly onArtError: (src: string) => void;
  readonly onSelectOpponent: (opponent: CommanderDeckEntry) => void;
  readonly onClose: () => void;
}

export function CommanderOpponentSheet(props: CommanderOpponentSheetProps): ReactElement {
  const dialogRef = useRef<ContainerNode | null>(null);
  const playerTitle = commanderDeckTitle(props.playerCommander, props.playerDeck.name);
  const playerHeroSrc = resolveCommanderHeroArt(
    props.artFor,
    props.playerCommander,
    props.playerDeck.commander,
    props.tableArt,
    props.failedArt,
  );

  useDismissable({
    open: true,
    within: () => dialogRef.current,
    outside: true,
    onDismiss: props.onClose,
  });

  return h(
    'div',
    {
      className: 'mtg-lib-sheet-backdrop',
      role: 'presentation',
      onClick: (event: { target: unknown; currentTarget: unknown }) => {
        if (event.target === event.currentTarget) props.onClose();
      },
    },
    h(
      'section',
      {
        ref: (node: unknown) => {
          dialogRef.current = node as ContainerNode | null;
        },
        className: 'mtg-lib-sheet',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': `Choose opponent for ${playerTitle}`,
      },
      h(
        'header',
        { className: 'mtg-lib-sheet__head', 'data-has-art': String(playerHeroSrc !== null) },
        playerHeroSrc !== null
          ? h('img', {
              className: 'mtg-lib-sheet__hero-img',
              src: playerHeroSrc,
              alt: '',
              'aria-hidden': 'true',
              onError: () => props.onArtError(playerHeroSrc),
            })
          : null,
        h('div', { className: 'mtg-lib-sheet__hero-scrim', 'aria-hidden': 'true' }),
        h(
          'div',
          { className: 'mtg-lib-sheet__title-wrap' },
          h(
            'div',
            { className: 'mtg-lib-sheet__badges' },
            h('span', { className: 'mtg-lib-tag' }, props.setCode),
            deckColorPips(commanderDeckColors(props.playerCommander, props.playerDeck.commander)),
          ),
          h('h2', { className: 'mtg-lib-sheet__title' }, 'Choose opponent'),
          h(
            'p',
            { className: 'mtg-lib-sheet__subtitle' },
            `Piloting ${playerTitle} (${props.playerCommander.name})`,
          ),
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'mtg-btn mtg-lib-sheet__close',
            'aria-label': 'Close opponent chooser',
            onClick: props.onClose,
          },
          'Close',
        ),
      ),
      h(
        'div',
        { className: 'mtg-lib-sheet__body' },
        h(
          'div',
          { className: 'mtg-cmd-opp-grid', role: 'list', 'aria-label': 'Opposing commander decks' },
          ...props.candidates.map((candidate) => {
            const oppTitle = commanderDeckTitle(candidate.commander, candidate.name);
            const oppColors = commanderDeckColors(candidate.commander, candidate.commander);
            const oppArt = resolveCommanderHeroArt(
              props.artFor,
              candidate.commander,
              candidate.commander,
              props.tableArt,
              props.failedArt,
            );
            const oppStats = computeCommanderDeckStats(candidate.commander, candidate.cards);
            return h(
              'div',
              { key: candidate.id, role: 'listitem' },
              h(
                'button',
                {
                  type: 'button',
                  className: 'mtg-cmd-opp-card',
                  ...deckColorAttributes(oppColors),
                  'aria-label': `Play vs ${oppTitle} (${candidate.commander.name})`,
                  onClick: () => props.onSelectOpponent(candidate),
                },
                h(
                  'div',
                  { className: 'mtg-cmd-opp-card__thumb', 'aria-hidden': 'true' },
                  oppArt !== null
                    ? h('img', {
                        className: 'mtg-lib-card__thumb-img',
                        src: oppArt,
                        alt: '',
                        loading: 'lazy',
                        onError: () => props.onArtError(oppArt),
                      })
                    : h(
                        'span',
                        { className: 'mtg-lib-card__monogram' },
                        deckMonogram(oppTitle, props.setCode),
                      ),
                ),
                h(
                  'div',
                  { className: 'mtg-cmd-opp-card__info' },
                  h(
                    'div',
                    { className: 'mtg-cmd-opp-card__top' },
                    h('span', { className: 'mtg-cmd-opp-card__title' }, oppTitle),
                    deckColorPips(oppColors),
                  ),
                  candidate.commander.name !== oppTitle
                    ? h('span', { className: 'mtg-cmd-opp-card__commander' }, candidate.commander.name)
                    : null,
                  h(
                    'span',
                    { className: 'mtg-cmd-opp-card__meta' },
                    `${String(oppStats.totalCards)} cards · ${String(oppStats.creatureCount)} creatures`,
                  ),
                ),
              ),
            );
          }),
        ),
      ),
    ),
  );
}

export interface CommanderDeckInspectSheetProps {
  readonly deck: CommanderDeckEntry;
  readonly activeCommander: Card;
  readonly collectionTitle: string;
  readonly setCode: string;
  readonly artFor: ArtResolver;
  readonly tableArt?: Readonly<Record<string, string>>;
  readonly failedArt: ReadonlySet<string>;
  readonly onArtError: (src: string) => void;
  readonly onSelectCommander: (commanderId: string) => void;
  readonly onPlayRandom: () => void;
  readonly onOpenChooseOpponent: () => void;
  readonly onClose: () => void;
}

export function CommanderDeckInspectSheet(props: CommanderDeckInspectSheetProps): ReactElement {
  const [inspectedCard, setInspectedCard] = useState<Card | null>(null);
  const dialogRef = useRef<ContainerNode | null>(null);
  const cardPeekRef = useRef<ContainerNode | null>(null);
  const bodyRef = useRef<{ scrollTop: number } | null>(null);
  const savedBodyScrollTop = useRef(0);

  const leaders = [props.deck.commander, ...props.deck.alternativeCommanders];
  const title = commanderDeckTitle(props.activeCommander, props.deck.name);
  const colors = commanderDeckColors(props.activeCommander, props.deck.commander);
  const heroArtSrc = resolveCommanderHeroArt(
    props.artFor,
    props.activeCommander,
    props.deck.commander,
    props.tableArt,
    props.failedArt,
  );
  const iconHref = setIconHref(props.setCode);

  const stats = useMemo(
    () => computeCommanderDeckStats(props.activeCommander, props.deck.cards),
    [props.activeCommander, props.deck.cards],
  );
  const groups = useMemo(
    () => groupCommanderDeckCards(props.activeCommander, props.deck.cards),
    [props.activeCommander, props.deck.cards],
  );

  const openCard = (card: Card): void => {
    if (bodyRef.current !== null) savedBodyScrollTop.current = bodyRef.current.scrollTop;
    setInspectedCard(card);
  };

  const closeCard = (): void => {
    setInspectedCard(null);
    const top = savedBodyScrollTop.current;
    const restore = (): void => {
      if (bodyRef.current !== null) bodyRef.current.scrollTop = top;
    };
    restore();
    const raf = (globalThis as { readonly requestAnimationFrame?: (cb: () => void) => number })
      .requestAnimationFrame;
    if (typeof raf === 'function') raf(restore);
  };

  useDismissable({
    open: inspectedCard === null,
    within: () => dialogRef.current,
    outside: true,
    onDismiss: props.onClose,
  });

  useDismissable({
    open: inspectedCard !== null,
    within: () => cardPeekRef.current,
    outside: true,
    onDismiss: closeCard,
  });

  const inspectedArt = inspectedCard !== null ? resolveCardArt(props.artFor, inspectedCard) : null;

  return h(
    Fragment,
    null,
    h(
      'div',
      {
        className: 'mtg-lib-sheet-backdrop',
        role: 'presentation',
        onClick: (event: { target: unknown; currentTarget: unknown }) => {
          if (event.target === event.currentTarget && inspectedCard === null) props.onClose();
        },
      },
      h(
        'section',
        {
          ref: (node: unknown) => {
            dialogRef.current = node as ContainerNode | null;
          },
          className: 'mtg-lib-sheet',
          ...deckColorAttributes(colors),
          role: 'dialog',
          'aria-modal': 'true',
          'aria-label': `Inspect decklist: ${title}`,
        },
        h(
          'header',
          { className: 'mtg-lib-sheet__head', 'data-has-art': String(heroArtSrc !== null) },
          heroArtSrc !== null
            ? h('img', {
                className: 'mtg-lib-sheet__hero-img',
                src: heroArtSrc,
                alt: `${props.activeCommander.name} art`,
                onError: () => props.onArtError(heroArtSrc),
              })
            : null,
          h('div', { className: 'mtg-lib-sheet__hero-scrim', 'aria-hidden': 'true' }),
          h(
            'div',
            { className: 'mtg-lib-sheet__title-wrap' },
            h(
              'div',
              { className: 'mtg-lib-sheet__badges' },
              h('span', { className: 'mtg-lib-tag' }, props.collectionTitle),
              h('span', { className: 'mtg-lib-tag' }, `${String(stats.totalCards)} cards`),
              deckColorPips(colors),
              heroArtSrc === null && iconHref !== null
                ? h('span', {
                    className: 'mtg-cmd-sheet-icon',
                    'aria-hidden': 'true',
                    style: { '--mtg-set-icon': `url("${iconHref}")` } as Record<string, string>,
                  })
                : null,
            ),
            h('h2', { className: 'mtg-lib-sheet__title' }, title),
            h('p', { className: 'mtg-lib-sheet__subtitle' }, props.activeCommander.name),
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'mtg-btn mtg-lib-sheet__close',
              'aria-label': 'Close decklist',
              onClick: props.onClose,
            },
            'Close',
          ),
        ),
        h(
          'div',
          {
            ref: (node: unknown) => {
              bodyRef.current = node as { scrollTop: number } | null;
            },
            className: 'mtg-lib-sheet__body',
          },
          leaders.length > 1
            ? h(
                'div',
                { className: 'mtg-cmd-sheet__leaders' },
                h('h3', { className: 'mtg-lib-detail__section-title' }, 'Commander'),
                h(
                  'div',
                  {
                    className: 'mtg-cmd-card__leaders',
                    role: 'group',
                    'aria-label': `${title} sheet commander`,
                  },
                  ...leaders.map((card) =>
                    h(
                      'button',
                      {
                        key: card.id,
                        type: 'button',
                        className: 'mtg-btn mtg-cmd-card__leader',
                        'aria-pressed': card.id === props.activeCommander.id,
                        'aria-label': card.name,
                        onClick: () => props.onSelectCommander(card.id),
                      },
                      h('span', null, commanderOptionLabel(card, title)),
                      h('span', { className: 'mtg-cmd-card__leader-kind' }, commanderKindLabel(card)),
                    ),
                  ),
                ),
              )
            : null,
          h(
            'div',
            { className: 'mtg-lib-detail__contents' },
            stats.curveSteps.length > 0
              ? h(
                  'div',
                  { className: 'mtg-lib-detail__curve', 'aria-label': 'Deck mana curve summary' },
                  h(
                    'div',
                    { className: 'mtg-lib-detail__curve-head' },
                    h('span', { className: 'mtg-lib-detail__list-title' }, 'Mana curve'),
                    h(
                      'span',
                      { className: 'mtg-lib-detail__list-count' },
                      `${String(stats.spellCount)} spells · ${String(stats.landCount)} lands`,
                    ),
                  ),
                  curveStrip(stats.curveSteps),
                )
              : null,
            ...groups.map((group) =>
              h(
                'div',
                { key: group.name, className: 'mtg-lib-detail__list-group' },
                h(
                  'div',
                  { className: 'mtg-lib-detail__list-head' },
                  h('span', { className: 'mtg-lib-detail__list-title' }, group.name),
                  h('span', { className: 'mtg-lib-detail__list-count' }, `${String(group.count)} cards`),
                ),
                h(
                  'ul',
                  { className: 'mtg-lib-detail__slots' },
                  ...group.slots.map((slot) =>
                    h(
                      'li',
                      { key: `${group.name}:${slot.card.name}`, className: 'mtg-lib-detail__slot' },
                      h(
                        'button',
                        {
                          type: 'button',
                          className: 'mtg-lib-detail__slot-btn',
                          'aria-label': `Inspect ${slot.card.name}`,
                          onClick: () => openCard(slot.card),
                        },
                        h('span', { className: 'mtg-lib-detail__slot-count' }, `${String(slot.count)}×`),
                        h('span', { className: 'mtg-lib-detail__slot-name' }, slot.card.name),
                        h('span', { className: 'mtg-lib-detail__slot-cat' }, slot.detail),
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
        h(
          'footer',
          { className: 'mtg-lib-sheet__foot' },
          h(
            'div',
            { className: 'mtg-lib-sheet__actions' },
            h(
              'button',
              {
                type: 'button',
                className: 'mtg-btn',
                onClick: props.onOpenChooseOpponent,
              },
              'Choose opponent',
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'mtg-btn',
                'data-variant': 'primary',
                onClick: props.onPlayRandom,
              },
              'Play random matchup',
            ),
          ),
        ),
      ),
    ),
    inspectedCard === null
      ? null
      : h(
          'div',
          {
            className: 'mtg-lib-cardpeek-backdrop',
            role: 'presentation',
            onClick: (event: { target: unknown; currentTarget: unknown }) => {
              if (event.target === event.currentTarget) closeCard();
            },
          },
          h(
            'div',
            {
              ref: (node: unknown) => {
                cardPeekRef.current = node as ContainerNode | null;
              },
              className: 'mtg-lib-cardpeek',
              role: 'dialog',
              'aria-modal': 'true',
              'aria-label': `Card inspector: ${inspectedCard.name}`,
            },
            h(ReadCard, {
              inspected: {
                key: `commander-peek-${inspectedCard.id}`,
                card: inspectedCard,
                art: inspectedArt,
              },
            }),
            h(
              'button',
              {
                type: 'button',
                className: 'mtg-btn mtg-lib-cardpeek__close',
                onClick: closeCard,
              },
              'Close card preview',
            ),
          ),
        ),
  );
}
