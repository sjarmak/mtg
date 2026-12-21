/**
 * Minimal glanceable cues for battlefield permanents and hand cards.
 *
 * Strictly capped at `MAX_GLANCE_CUES` (2) compact pills per card so crowded
 * boards stay legible, paired with readable tap/accessible labels that explain
 * each cue without replacing `FullCardView`.
 *
 * Every label is written in seat-neutral language (no second-person pronouns)
 * so both single-player and two-human tables read accurately.
 */
import { createElement } from 'react';
import type { ReactElement } from 'react';
import type { Card as DslCard } from '@mtg/dsl';
import {
  adventureFaceOf,
  hasTransformBackFace,
  isSagaCard,
  isSpellCard,
  isSplitRoom,
  KEYWORD_PRINT_NAMES,
  modalBackFaceOf,
  modalLandFaceOf,
  romanNumeral,
  sagaFinalChapter,
} from '@mtg/dsl';
import type { CardArt } from '../card/ArtSlot';

export const MAX_GLANCE_CUES = 2;
export const GLANCE_CUES_READOUT_LABEL = 'Card cues';

export type GlanceCueTone = 'neutral' | 'positive' | 'pending';

export interface GlanceCue {
  readonly key: string;
  /** Compact pill shown on the card thumbnail (e.g. `Fly`, `Next II`, `Flash`). */
  readonly badge: string;
  /** Full readable tap/accessible explanation paired with the compact pill. */
  readonly label: string;
  readonly tone: GlanceCueTone;
}

export interface GlanceCueInput {
  readonly card: DslCard;
  readonly zone: 'play' | 'hand';
  readonly art?: CardArt | null | undefined;
  /** Current lore counters on a Saga permanent. */
  readonly lore?: number | undefined;
  /** Additional keywords currently granted on the battlefield (printed English, lowercase). */
  readonly gainedKeywords?: readonly string[] | undefined;
}

interface KeywordCueSpec {
  readonly key: string;
  readonly badge: string;
  readonly name: string;
  readonly label: string;
  readonly tone: GlanceCueTone;
}

const KEYWORD_SPECS: Readonly<Record<string, KeywordCueSpec>> = {
  flash: {
    key: 'kw-flash',
    badge: 'Flash',
    name: 'Flash',
    label: 'Flash — can be cast at instant speed.',
    tone: 'positive',
  },
  flying: {
    key: 'kw-flying',
    badge: 'Fly',
    name: 'Flying',
    label: 'Flying — can only be blocked by creatures with flying or reach.',
    tone: 'neutral',
  },
  reach: {
    key: 'kw-reach',
    badge: 'Reach',
    name: 'Reach',
    label: 'Reach — can block creatures with flying.',
    tone: 'neutral',
  },
  deathtouch: {
    key: 'kw-deathtouch',
    badge: 'DT',
    name: 'Deathtouch',
    label: 'Deathtouch — any amount of damage dealt to a creature is lethal.',
    tone: 'pending',
  },
  'first strike': {
    key: 'kw-first-strike',
    badge: 'FS',
    name: 'First strike',
    label: 'First strike — deals combat damage before creatures without first strike.',
    tone: 'neutral',
  },
  'double strike': {
    key: 'kw-double-strike',
    badge: 'DS',
    name: 'Double strike',
    label: 'Double strike — deals both first-strike and regular combat damage.',
    tone: 'positive',
  },
  menace: {
    key: 'kw-menace',
    badge: 'Men',
    name: 'Menace',
    label: 'Menace — must be blocked by two or more creatures.',
    tone: 'neutral',
  },
  trample: {
    key: 'kw-trample',
    badge: 'Trample',
    name: 'Trample',
    label: 'Trample — excess combat damage can be dealt to the defending player or planeswalker.',
    tone: 'neutral',
  },
  lifelink: {
    key: 'kw-lifelink',
    badge: 'Life',
    name: 'Lifelink',
    label: 'Lifelink — damage dealt causes its controller to gain that much life.',
    tone: 'positive',
  },
  vigilance: {
    key: 'kw-vigilance',
    badge: 'Vig',
    name: 'Vigilance',
    label: 'Vigilance — attacking does not cause this creature to tap.',
    tone: 'neutral',
  },
  hexproof: {
    key: 'kw-hexproof',
    badge: 'Hex',
    name: 'Hexproof',
    label: 'Hexproof — cannot be targeted by spells or abilities opponents control.',
    tone: 'positive',
  },
  indestructible: {
    key: 'kw-indestructible',
    badge: 'Indest',
    name: 'Indestructible',
    label: 'Indestructible — damage and destroy effects do not destroy this permanent.',
    tone: 'positive',
  },
  haste: {
    key: 'kw-haste',
    badge: 'Haste',
    name: 'Haste',
    label: 'Haste — can attack and tap on the turn it enters.',
    tone: 'neutral',
  },
  defender: {
    key: 'kw-defender',
    badge: 'Def',
    name: 'Defender',
    label: 'Defender — cannot attack.',
    tone: 'pending',
  },
};

const PLAY_KEYWORD_ORDER: readonly string[] = [
  'flying',
  'reach',
  'deathtouch',
  'double strike',
  'first strike',
  'menace',
  'trample',
  'lifelink',
  'vigilance',
  'hexproof',
  'indestructible',
  'defender',
];

const HAND_KEYWORD_ORDER: readonly string[] = [
  'flash',
  'flying',
  'reach',
  'deathtouch',
  'double strike',
  'first strike',
  'haste',
  'menace',
  'trample',
  'lifelink',
  'vigilance',
  'hexproof',
  'indestructible',
  'defender',
];

const ROMAN_VALUE: Readonly<Record<string, number>> = {
  I: 1,
  II: 2,
  III: 3,
  IV: 4,
  V: 5,
  VI: 6,
};

function printedSagaFinalChapter(oracleText: string | null | undefined): number | null {
  if (oracleText === null || oracleText === undefined || oracleText.length === 0) return null;
  let maxChapter = 0;
  for (const line of oracleText.split('\n')) {
    const match = /^([IVX]+(?:,\s*[IVX]+)*)\s*—/u.exec(line.trim());
    if (match === null) continue;
    for (const part of (match[1] ?? '').split(',')) {
      const value = ROMAN_VALUE[part.trim()] ?? 0;
      if (value > maxChapter) maxChapter = value;
    }
  }
  return maxChapter > 0 ? maxChapter : null;
}

function printedCardKeywords(oracleText: string | null | undefined): readonly string[] {
  if (oracleText === null || oracleText === undefined || oracleText.length === 0) return [];
  const cleaned = oracleText.replace(/\([^)]*\)/gu, '');
  const found: string[] = [];
  for (const line of cleaned.split('\n')) {
    const trimmed = line.trim();
    if (trimmed.length === 0) continue;
    // Only extract standalone keyword lines (e.g. "Flying, vigilance"), never prose sentences.
    const parts = trimmed.split(',').map((part) => part.trim().toLowerCase());
    if (parts.length > 0 && parts.every((part) => part in KEYWORD_SPECS)) {
      found.push(...parts);
    }
  }
  return found;
}

const KEYWORD_ABILITY_MAP: Readonly<Record<string, string>> = {
  flash: 'flash',
  doubleStrike: 'double strike',
  defender: 'defender',
  hexproof: 'hexproof',
  indestructible: 'indestructible',
};

function collectKeywords(input: GlanceCueInput): ReadonlySet<string> {
  const result = new Set<string>();
  if (input.card.kind !== 'land') {
    for (const kw of input.card.keywords) {
      const printed = KEYWORD_PRINT_NAMES[kw]?.toLowerCase();
      if (printed !== undefined) result.add(printed);
    }
  }
  for (const ability of input.card.keywordAbilities ?? []) {
    const mapped = KEYWORD_ABILITY_MAP[ability.kind];
    if (mapped !== undefined) result.add(mapped);
  }
  for (const kw of printedCardKeywords(input.art?.printedFrame?.oracleText)) {
    result.add(kw);
  }
  for (const kw of input.gainedKeywords ?? []) {
    result.add(kw.trim().toLowerCase());
  }
  return result;
}

function isSagaLike(input: GlanceCueInput): boolean {
  if (isSagaCard(input.card)) return true;
  const typeLine = input.art?.printedFrame?.typeLine;
  return typeLine !== undefined && /\bSaga\b/u.test(typeLine);
}

function sagaCueFor(input: GlanceCueInput): GlanceCue | null {
  if (!isSagaLike(input)) return null;
  const finalChapter =
    sagaFinalChapter(input.card.abilities) ?? printedSagaFinalChapter(input.art?.printedFrame?.oracleText);
  if (input.zone === 'hand') {
    return {
      key: 'saga',
      badge: 'Saga',
      label:
        finalChapter === null
          ? 'Saga — advances one chapter each precombat main phase.'
          : `Saga (${romanNumeral(finalChapter)} chapters) — advances one chapter each precombat main phase.`,
      tone: 'positive',
    };
  }
  const lore = input.lore;
  if (lore === undefined || finalChapter === null) return null;
  if (lore >= finalChapter) {
    const finalLabel = romanNumeral(finalChapter);
    return {
      key: 'saga-final',
      badge: `Final ${finalLabel}`,
      label: `Final Saga chapter (${finalLabel} of ${finalLabel}) — sacrifices after resolving.`,
      tone: 'pending',
    };
  }
  const next = lore + 1;
  const nextLabel = romanNumeral(next);
  const finalLabel = romanNumeral(finalChapter);
  return {
    key: 'saga-next',
    badge: `Next ${nextLabel}`,
    label: `Next Saga chapter: ${nextLabel} of ${finalLabel} — advances on precombat main phase.`,
    tone: 'positive',
  };
}

function handLayoutCue(card: DslCard): GlanceCue | null {
  if (adventureFaceOf(card) !== null) {
    return {
      key: 'face-adventure',
      badge: 'Adv',
      label: 'Adventure — can be cast as an Adventure or as a permanent.',
      tone: 'neutral',
    };
  }
  if ((isSpellCard(card) && card.splitSpell !== undefined) || isSplitRoom(card)) {
    return {
      key: 'face-split',
      badge: 'Split',
      label: 'Split card — has two halves; open full card to read both.',
      tone: 'neutral',
    };
  }
  if (
    hasTransformBackFace(card) ||
    modalBackFaceOf(card) !== null ||
    modalLandFaceOf(card) !== null ||
    card.kind === 'battle'
  ) {
    return {
      key: 'face-dfc',
      badge: '2-face',
      label: 'Double-faced card — open full card to inspect both faces.',
      tone: 'neutral',
    };
  }
  return null;
}

/** Extracts up to `MAX_GLANCE_CUES` high-signal cues for a battlefield or hand card. */
export function glanceCuesFor(input: GlanceCueInput): readonly GlanceCue[] {
  const cues: GlanceCue[] = [];
  const saga = sagaCueFor(input);
  if (saga !== null) cues.push(saga);

  const keywords = collectKeywords(input);
  const order = input.zone === 'hand' ? HAND_KEYWORD_ORDER : PLAY_KEYWORD_ORDER;
  const matchedSpecs = order
    .filter((kw) => keywords.has(kw))
    .map((kw) => KEYWORD_SPECS[kw])
    .filter((spec): spec is KeywordCueSpec => spec !== undefined);

  const remainingSlots = MAX_GLANCE_CUES - cues.length;
  const shownKeywords = matchedSpecs.slice(0, remainingSlots);
  const overflowKeywords = matchedSpecs.slice(remainingSlots);

  for (let index = 0; index < shownKeywords.length; index += 1) {
    const spec = shownKeywords[index]!;
    const isLastShown = index === shownKeywords.length - 1;
    const label =
      isLastShown && overflowKeywords.length > 0
        ? `${spec.label} Also: ${overflowKeywords.map((extra) => extra.name).join(', ')}.`
        : spec.label;
    cues.push({
      key: spec.key,
      badge: spec.badge,
      label,
      tone: spec.tone,
    });
  }

  if (input.zone === 'hand' && cues.length < MAX_GLANCE_CUES) {
    const layoutCue = handLayoutCue(input.card);
    if (layoutCue !== null) cues.push(layoutCue);
  }

  return cues.slice(0, MAX_GLANCE_CUES);
}

/** Compact pill strip pinned to the bottom-left corner of a card slot. */
export function glanceCueStrip(cues: readonly GlanceCue[], zone: 'play' | 'hand'): ReactElement | null {
  if (cues.length === 0) return null;
  return createElement(
    'span',
    { className: 'mtg-slot__cues', 'data-cue-zone': zone },
    ...cues.map((cue) =>
      createElement(
        'span',
        {
          key: cue.key,
          className: 'mtg-cue',
          'data-cue': cue.key,
          'data-tone': cue.tone,
          role: 'img',
          'aria-label': cue.label,
          title: cue.label,
        },
        cue.badge,
      ),
    ),
  );
}

/** Readable tap-label readout paired with the inspected card in `PlayRail`. */
export function glanceCueReadout(cues: readonly GlanceCue[]): ReactElement | null {
  if (cues.length === 0) return null;
  return createElement(
    'ul',
    { className: 'mtg-rail-cues', role: 'list', 'aria-label': GLANCE_CUES_READOUT_LABEL },
    ...cues.map((cue) =>
      createElement(
        'li',
        { key: cue.key, className: 'mtg-rail-cues__item', 'data-cue': cue.key },
        createElement(
          'span',
          { className: 'mtg-cue mtg-rail-cues__badge', 'data-tone': cue.tone },
          cue.badge,
        ),
        createElement('span', { className: 'mtg-rail-cues__label' }, cue.label),
      ),
    ),
  );
}
