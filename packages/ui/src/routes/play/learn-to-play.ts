/**
 * Progressive 13-level "Learn to Play Magic" curriculum (Levels 1–8 basics and
 * mechanics + Levels 9–13 Intro to Archetypes 5-deck gauntlet), 40-card starter
 * decks, offline bundle resolver, and localStorage completion tracking.
 *
 * Designed so every card compiles 100% natively with localized core/iconic set
 * artwork, runs against the full-strength (`strong`) kernel bot, and defaults
 * card read pace to `learning` on launch.
 */
import { createElement as h } from 'react';
import type { ReactElement } from 'react';
import { CardSchema, ColorSchema, type Card, type Color } from '@mtg/dsl';
import type { DeckList } from '@mtg/kernel';
import { z } from 'zod';
import { deckColorPips } from '../deck/DeckCard';
import { readStored, writeStored } from '../deck/local-store';
import type { Opponent } from './availability';
import rawLearnToPlayBundle from './learn-to-play-bundle.json';
import type {
  PlayLibraryDeckOption,
  PlayLibraryDeckSlot,
  PlayLibraryEntry,
  PlayLibraryEra,
  PlayLibraryLaunchTarget,
  PlayLibraryStyle,
} from './play-library-model';

export const LEARN_TO_PLAY_SOURCE_PREFIX = 'learn-to-play:';
export const LEARN_TO_PLAY_SHELF_LABEL = 'Learn to Play Magic';
export const LEARN_TO_PLAY_COMPLETED_KEY = 'mtg.learnToPlay.completed.v1';

const LearnToPlaySlotSchema = z.strictObject({
  name: z.string().min(1),
  count: z.number().int().positive(),
  category: z.string().min(1),
});

const LearnToPlayDeckSchema = z
  .strictObject({
    id: z.string().min(1),
    name: z.string().min(1),
    style: z.enum(['Aggro', 'Control', 'Midrange', 'Combo', 'Ramp']),
    colors: z.array(ColorSchema).min(1).readonly(),
    slots: z.array(LearnToPlaySlotSchema).min(1).readonly(),
    cardIds: z.array(z.string().min(1)).length(40).readonly(),
  })
  .superRefine((deck, ctx) => {
    const slotTotal = deck.slots.reduce((sum, slot) => sum + slot.count, 0);
    if (slotTotal !== 40) {
      ctx.addIssue({
        code: 'custom',
        message: `Learn to Play deck ${deck.id} must have 40 cards in slots, got ${String(slotTotal)}`,
      });
    }
  });

const LearnToPlayLevelSchema = z.strictObject({
  id: z.string().min(1),
  level: z.number().int().min(1).max(13),
  track: z.enum(['curriculum', 'archetypes']).optional(),
  title: z.string().min(1),
  subtitle: z.string().min(1),
  blurb: z.string().min(1),
  whatYoullLearn: z.array(z.string().min(1)).min(1).readonly(),
  howToWin: z.string().min(1),
  era: z.literal('Classic'),
  decks: z.tuple([LearnToPlayDeckSchema, LearnToPlayDeckSchema]),
  deckOptionIds: z.array(z.string().min(1)).min(2).readonly().optional(),
});

export const LearnToPlayBundleSchema = z
  .strictObject({
    version: z.literal(1),
    contentCode: z.string().regex(/^learn-to-play-[a-f0-9]{64}$/),
    levels: z.array(LearnToPlayLevelSchema).length(13).readonly(),
    cards: z.array(CardSchema).min(1).readonly(),
    art: z.record(z.string(), z.string().min(1)),
  })
  .superRefine((bundle, ctx) => {
    const cardIds = new Set(bundle.cards.map((card) => card.id));
    const decksById = new Map<string, z.infer<typeof LearnToPlayDeckSchema>>();
    for (const level of bundle.levels) {
      for (const deck of level.decks) {
        const existing = decksById.get(deck.id);
        if (existing === undefined) {
          decksById.set(deck.id, deck);
        } else if (existing.name !== deck.name || existing.cardIds.join(',') !== deck.cardIds.join(',')) {
          ctx.addIssue({
            code: 'custom',
            message: `Learn to Play deck "${deck.id}" has conflicting definitions across levels.`,
          });
        }
        for (const cardId of deck.cardIds) {
          if (!cardIds.has(cardId)) {
            ctx.addIssue({
              code: 'custom',
              message: `Learn to Play deck "${deck.id}" references missing card "${cardId}".`,
            });
          }
          if (bundle.art[cardId] === undefined) {
            ctx.addIssue({
              code: 'custom',
              message: `Learn to Play card "${cardId}" is missing art.`,
            });
          }
        }
      }
    }
    for (const level of bundle.levels) {
      for (const optionId of level.deckOptionIds ?? []) {
        if (!decksById.has(optionId)) {
          ctx.addIssue({
            code: 'custom',
            message: `Learn to Play level "${level.id}" references unknown deckOptionId "${optionId}".`,
          });
        }
      }
    }
  });

export type LearnToPlayDeck = Readonly<z.infer<typeof LearnToPlayDeckSchema>>;
export type LearnToPlayLevel = Readonly<z.infer<typeof LearnToPlayLevelSchema>>;
export type LearnToPlayBundle = Readonly<z.infer<typeof LearnToPlayBundleSchema>>;

export const LEARN_TO_PLAY_BUNDLE: LearnToPlayBundle = LearnToPlayBundleSchema.parse(rawLearnToPlayBundle);

const CARDS_BY_ID: ReadonlyMap<string, Card> = new Map(
  LEARN_TO_PLAY_BUNDLE.cards.map((card) => [card.id, card]),
);

const DECKS_BY_ID: ReadonlyMap<string, LearnToPlayDeck> = (() => {
  const byId = new Map<string, LearnToPlayDeck>();
  for (const level of LEARN_TO_PLAY_BUNDLE.levels) {
    for (const deck of level.decks) {
      if (!byId.has(deck.id)) byId.set(deck.id, deck);
    }
  }
  return byId;
})();

const ART_BY_NAME: Readonly<Record<string, string>> = (() => {
  const byName: Record<string, string> = {};
  for (const card of LEARN_TO_PLAY_BUNDLE.cards) {
    const uri = LEARN_TO_PLAY_BUNDLE.art[card.id];
    if (uri === undefined || uri.length === 0) continue;
    const key = card.name.trim().toLocaleLowerCase();
    if (byName[key] === undefined) byName[key] = uri;
  }
  return byName;
})();

export function learnToPlayArtById(): Readonly<Record<string, string>> {
  return LEARN_TO_PLAY_BUNDLE.art;
}

export function learnToPlayArtByName(): Readonly<Record<string, string>> {
  return ART_BY_NAME;
}

export function resolveLearnToPlayLevel(levelId: string): LearnToPlayLevel | undefined {
  return LEARN_TO_PLAY_BUNDLE.levels.find((level) => level.id === levelId);
}

export function resolveLearnToPlayDeckList(
  levelId: string,
  deckId: string,
): { readonly level: LearnToPlayLevel; readonly deck: LearnToPlayDeck; readonly list: DeckList } {
  const level = resolveLearnToPlayLevel(levelId);
  if (level === undefined) {
    throw new Error(`Unknown Learn to Play level "${levelId}".`);
  }
  const allowedIds = new Set<string>([
    ...level.decks.map((candidate) => candidate.id),
    ...(level.deckOptionIds ?? []),
  ]);
  const deck = allowedIds.has(deckId)
    ? (level.decks.find((candidate) => candidate.id === deckId) ?? DECKS_BY_ID.get(deckId))
    : undefined;
  if (deck === undefined) {
    throw new Error(`Unknown deck "${deckId}" in ${level.title}.`);
  }
  const cards = deck.cardIds.map((cardId) => {
    const card = CARDS_BY_ID.get(cardId);
    if (card === undefined) {
      throw new Error(`Learn to Play bundle is missing compiled card "${cardId}" for ${deck.id}.`);
    }
    return card;
  });
  return {
    level,
    deck,
    list: { name: deck.name, cards },
  };
}

export function readCompletedLearnToPlayLevels(): ReadonlySet<string> {
  const raw = readStored(LEARN_TO_PLAY_COMPLETED_KEY);
  if (raw === null || raw.length === 0) return new Set();
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    const validIds = new Set(LEARN_TO_PLAY_BUNDLE.levels.map((lvl) => lvl.id));
    return new Set(parsed.filter((item): item is string => typeof item === 'string' && validIds.has(item)));
  } catch {
    return new Set();
  }
}

function saveCompletedLearnToPlayLevels(ids: ReadonlySet<string>): void {
  writeStored(LEARN_TO_PLAY_COMPLETED_KEY, JSON.stringify([...ids].sort()));
}

export function isLearnToPlayLevelCompleted(levelId: string): boolean {
  return readCompletedLearnToPlayLevels().has(levelId);
}

export function setLearnToPlayLevelCompleted(levelId: string, completed: boolean): ReadonlySet<string> {
  const next = new Set(readCompletedLearnToPlayLevels());
  if (completed) next.add(levelId);
  else next.delete(levelId);
  saveCompletedLearnToPlayLevels(next);
  return next;
}

export function toggleLearnToPlayLevelCompleted(levelId: string): ReadonlySet<string> {
  const current = readCompletedLearnToPlayLevels();
  return setLearnToPlayLevelCompleted(levelId, !current.has(levelId));
}

function toDeckOption(deck: LearnToPlayDeck): PlayLibraryDeckOption {
  const slots: readonly PlayLibraryDeckSlot[] = deck.slots.map((slot) => ({
    name: slot.name,
    count: slot.count,
    category: slot.category,
  }));
  return {
    id: deck.id,
    name: deck.name,
    style: deck.style,
    colors: deck.colors,
    main: slots,
    sideboard: [],
  };
}

export function buildLearnToPlayEntries(): readonly PlayLibraryEntry[] {
  const totalLevels = LEARN_TO_PLAY_BUNDLE.levels.length;
  return LEARN_TO_PLAY_BUNDLE.levels.map((lvl): PlayLibraryEntry => {
    const [deckA, deckB] = lvl.decks;
    const isArchetypes = lvl.track === 'archetypes';
    const colors: readonly Color[] = [...new Set([...deckA.colors, ...deckB.colors])];
    const styles: readonly PlayLibraryStyle[] = [...new Set([deckA.style, deckB.style])];
    const deckOptions: readonly PlayLibraryDeckOption[] =
      lvl.deckOptionIds !== undefined
        ? lvl.deckOptionIds
            .map((optionId) => DECKS_BY_ID.get(optionId))
            .filter((deck): deck is LearnToPlayDeck => deck !== undefined)
            .map((deck) => toDeckOption(deck))
        : [toDeckOption(deckA), toDeckOption(deckB)];
    return {
      id: lvl.id,
      title: lvl.title,
      subtitle: lvl.subtitle,
      eventLabel: isArchetypes
        ? `Intro to Archetypes · Level ${String(lvl.level)} of ${String(totalLevels)} · 40-card fast game`
        : `Level ${String(lvl.level)} of ${String(totalLevels)} · 40-card fast game`,
      blurb: lvl.blurb,
      featuredClassic: false,
      shelf: 'learn-to-play',
      format: 'Learn to Play',
      styles,
      era: lvl.era as PlayLibraryEra,
      mode: 'Constructed',
      formatCode: `LVL ${String(lvl.level)}`,
      colors,
      engine: 'kernel',
      lanSupported: false,
      lanReason: 'Learn to Play levels launch offline against the full-strength Strong bot.',
      status: {
        compiled: true,
        qualified: true,
        bundled: true,
        playable: true,
        kind: 'playable',
        pillLabel: 'Playable',
      },
      provenance: {
        source: 'Learn to Play Magic Curriculum',
        event: isArchetypes
          ? `Level ${String(lvl.level)} · Intro to Archetypes Gauntlet`
          : `Level ${String(lvl.level)} · Progressive Starter Track`,
        rulesNote:
          '40-card decks · Auto-defaults Read pace to Learning (pauses once per new card) · Full-strength Strong bot',
        formatLabel: 'Learn to Play',
      },
      learnToPlay: {
        level: lvl.level,
        whatYoullLearn: lvl.whatYoullLearn,
        howToWin: lvl.howToWin,
      },
      contents: {
        kind: 'decklist',
        deckName: deckA.name,
        main: deckA.slots.map((slot) => ({ name: slot.name, count: slot.count, category: slot.category })),
        sideboard: [],
        opponentDeckName: deckB.name,
        opponentMain: deckB.slots.map((slot) => ({
          name: slot.name,
          count: slot.count,
          category: slot.category,
        })),
        opponentSideboard: [],
        formatId: lvl.id,
        deckId: deckA.id,
        opponentDeckId: deckB.id,
        deckOptions,
      },
      launch: {
        kind: 'learn-to-play',
        levelId: lvl.id,
        deckId: deckA.id,
        opponentDeckId: deckB.id,
      },
    };
  });
}

export function renderLearnToPlayCard(input: {
  readonly entry: PlayLibraryEntry;
  readonly swapped: boolean;
  readonly completed: boolean;
  readonly artSrc?: string | null;
  readonly colorAttrs?: Readonly<Record<string, string>>;
  readonly onArtError?: (src: string) => void;
  readonly onSwap: (entryId: string) => void;
  readonly onToggleComplete: (entryId: string) => void;
  readonly onLaunch: (entry: PlayLibraryEntry, target: PlayLibraryLaunchTarget, opponent: Opponent) => void;
  readonly onOpen: (entry: PlayLibraryEntry) => void;
}): ReactElement | null {
  const { entry, swapped, completed } = input;
  if (entry.contents.kind !== 'decklist' || entry.launch.kind !== 'learn-to-play') return null;
  const baseYourName = entry.contents.deckName;
  const baseTheirName = entry.contents.opponentDeckName ?? 'Opponent';
  const yourName = swapped ? baseTheirName : baseYourName;
  const theirName = swapped ? baseYourName : baseTheirName;
  const launch: PlayLibraryLaunchTarget = swapped
    ? {
        ...entry.launch,
        deckId: entry.launch.opponentDeckId,
        opponentDeckId: entry.launch.deckId,
      }
    : entry.launch;
  const guide = entry.learnToPlay;
  const artSrc = input.artSrc ?? null;
  const hasArt = artSrc !== null && artSrc.length > 0;

  return h(
    'article',
    {
      key: entry.id,
      className: 'mtg-lib-card mtg-lib-card--featured mtg-lib-card--learn',
      'data-playable': 'true',
      'data-completed': String(completed),
      ...(input.colorAttrs ?? {}),
      'aria-label': `${entry.title} lesson card`,
    },
    h(
      'div',
      { className: 'mtg-lib-card__hero', 'data-has-art': String(hasArt) },
      hasArt
        ? h('img', {
            className: 'mtg-lib-card__hero-img',
            src: artSrc,
            alt: '',
            'aria-hidden': 'true',
            loading: 'lazy',
            onError: () => input.onArtError?.(artSrc),
          })
        : null,
      h('div', { className: 'mtg-lib-card__hero-scrim', 'aria-hidden': 'true' }),
      h(
        'div',
        { className: 'mtg-lib-card__hero-top' },
        h(
          'span',
          { className: 'mtg-lib-card__eyebrow' },
          guide === undefined ? 'Learn' : `Level ${String(guide.level)}`,
        ),
        h(
          'div',
          { className: 'mtg-lib-card__hero-badges' },
          completed
            ? h(
                'span',
                { className: 'mtg-lib-completed-pill', 'data-testid': 'learn-completed-badge' },
                'Completed',
              )
            : null,
          entry.resume === undefined ? null : h('span', { className: 'mtg-lib-resume-pill' }, 'Resume'),
          deckColorPips(entry.colors),
        ),
      ),
    ),
    h(
      'div',
      { className: 'mtg-lib-card__body' },
      h('h3', { className: 'mtg-lib-card__title' }, entry.title),
      h(
        'p',
        { className: 'mtg-lib-card__matchup' },
        h('strong', null, yourName),
        ' vs ',
        h('span', null, theirName),
      ),
      h('p', { className: 'mtg-lib-card__blurb' }, entry.blurb),
      guide === undefined
        ? null
        : h(
            'div',
            { className: 'mtg-lib-learn-guide' },
            h('p', { className: 'mtg-lib-learn-guide__heading' }, "What you'll learn"),
            h(
              'ul',
              { className: 'mtg-lib-learn-list' },
              ...guide.whatYoullLearn.map((concept) => h('li', { key: concept }, concept)),
            ),
            h('p', { className: 'mtg-lib-learn-win' }, h('strong', null, 'How to win: '), guide.howToWin),
          ),
      h(
        'div',
        { className: 'mtg-lib-card__actions' },
        h(
          'button',
          {
            type: 'button',
            className: 'mtg-btn mtg-lib-card__play',
            'data-variant': 'primary',
            onClick: () => input.onLaunch(entry, launch, 'bot'),
          },
          `Play as ${yourName}`,
        ),
        h(
          'div',
          { className: 'mtg-lib-card__actions-row' },
          h(
            'button',
            {
              type: 'button',
              className: 'mtg-btn mtg-lib-card__swap',
              'aria-pressed': swapped,
              onClick: () => input.onSwap(entry.id),
            },
            'Swap sides',
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'mtg-btn mtg-lib-card__inspect',
              'aria-label': `Inspect ${entry.title}`,
              onClick: () => input.onOpen(entry),
            },
            'Decklists',
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'mtg-btn mtg-lib-card__complete',
              'aria-pressed': completed,
              onClick: () => input.onToggleComplete(entry.id),
            },
            completed ? 'Completed' : 'Mark Complete',
          ),
        ),
      ),
    ),
  );
}

export function renderLearnToPlayDetailSection(input: {
  readonly entry: PlayLibraryEntry;
  readonly completed: boolean;
  readonly onToggleComplete: () => void;
}): ReactElement | null {
  const guide = input.entry.learnToPlay;
  if (guide === undefined) return null;
  return h(
    'div',
    { className: 'mtg-lib-detail__provenance mtg-lib-detail__learn', 'aria-label': 'Lesson guide' },
    h(
      'div',
      { className: 'mtg-lib-detail__contents-head' },
      h('h3', { className: 'mtg-lib-detail__section-title' }, "What you'll learn"),
      h(
        'button',
        {
          type: 'button',
          className: 'mtg-btn mtg-lib-card__complete',
          'aria-pressed': input.completed,
          onClick: input.onToggleComplete,
        },
        input.completed ? 'Completed' : 'Mark Complete',
      ),
    ),
    h(
      'ul',
      { className: 'mtg-lib-learn-list' },
      ...guide.whatYoullLearn.map((concept) => h('li', { key: concept }, concept)),
    ),
    h('p', { className: 'mtg-lib-learn-win' }, h('strong', null, 'How to win: '), guide.howToWin),
    h(
      'p',
      { className: 'mtg-lib-detail__hint' },
      'Card read time auto-defaults to Learning (pauses once per unfamiliar card) against the full-strength Strong bot.',
    ),
  );
}
