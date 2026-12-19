/**
 * Official token illustration fallback for native-kernel play.
 *
 * Custom sets (`dcc`, `xmp`) generate their own `token-*` entries directly in
 * `sets/<stem>/art.json`. Official sets (`m11`, `m13`, `rtr`, ...) and native
 * tables (Local Commander, Curated Momir) often ship card-only manifests while
 * the official `t<set>` token printings are already staged alongside the
 * printed formats and Legacy Cube. This module bridges those staged token
 * sheets into an `ArtResolver` without overriding any illustration the set's
 * own manifest already provides.
 */
import type { Card as DslCard } from '@mtg/dsl';
import { isTokenCard, KEYWORD_PRINT_NAMES } from '@mtg/dsl';
import type { PrintedTokenPrinting } from '@mtg/printed-card';
import type { CardArt } from '../card/ArtSlot';
import { resolveArtHref, type ArtResolver } from './art-manifest';
import type { PrintedFormatRow } from './printed-format';
import type { SetOrigin } from './set-origin';

const FALLBACK_FORMAT_IDS: readonly string[] = ['commander-precons', 'rtr', 'm13', 'm11'];

/** Unified official token sheet staged alongside native snapshots and external bundles. */
export const OFFICIAL_TOKENS_URL = 'official-token-printings-v1.json';

function normalizedTokenName(value: string): string {
  return value
    .trim()
    .toLocaleLowerCase()
    .replace(/\s+token$/u, '');
}

function sortedColors(colors: readonly string[]): string {
  return [...colors].sort().join('');
}

function artCropOf(printing: PrintedTokenPrinting): string | undefined {
  if (printing.art.status === 'missing') return undefined;
  const image =
    printing.art.images.find((candidate) => candidate.face === 0) ??
    printing.art.images.find((candidate) => candidate.face === null) ??
    printing.art.images[0];
  const src = image?.uris['art_crop'];
  if (src === undefined || src.length === 0) return undefined;
  return resolveArtHref(src);
}

function matchesName(printing: PrintedTokenPrinting, target: string): boolean {
  if (normalizedTokenName(printing.name) === target) return true;
  return (printing.observedNames ?? []).some((name) => normalizedTokenName(name) === target);
}

/**
 * Resolves an official token printing's illustration for a kernel token card.
 *
 * Matching narrows progressively by name, colors, creature/noncreature kind,
 * printed power/toughness (mapping DSL `0/0` CDA/X-tokens to star/star when
 * available), and keywords. Returns `null` for nontoken cards or when no
 * matching printing carries an `art_crop` URI.
 */
export function tokenPrintingArt(
  card: DslCard,
  tokens: readonly PrintedTokenPrinting[],
  origin?: SetOrigin,
): CardArt | null {
  if (!isTokenCard(card) || tokens.length === 0) return null;
  const target = normalizedTokenName(card.name);
  let candidates = tokens.filter(
    (printing) => matchesName(printing, target) && artCropOf(printing) !== undefined,
  );
  if (candidates.length === 0) return null;

  const colorKey = sortedColors(card.colors);
  const byColor = candidates.filter((printing) => sortedColors(printing.colors) === colorKey);
  if (byColor.length > 0) candidates = byColor;

  const isCreature = card.kind === 'creature';
  const byKind = candidates.filter((printing) => /\bCreature\b/i.test(printing.typeLine) === isCreature);
  if (byKind.length > 0) candidates = byKind;

  if (card.kind === 'creature') {
    const power = String(card.power);
    const toughness = String(card.toughness);
    const byExactPt = candidates.filter(
      (printing) => printing.power === power && printing.toughness === toughness,
    );
    if (byExactPt.length > 0) {
      candidates = byExactPt;
    } else if (card.power === 0 && card.toughness === 0) {
      const byStarPt = candidates.filter((printing) => printing.power === '*' && printing.toughness === '*');
      if (byStarPt.length > 0) candidates = byStarPt;
    }
  }

  if (card.keywords.length > 0) {
    const expected = card.keywords.map((keyword) => KEYWORD_PRINT_NAMES[keyword].toLocaleLowerCase());
    const byKeywords = candidates.filter((printing) => {
      const text = (printing.faces[0]?.oracleText ?? '').toLocaleLowerCase();
      return expected.every((keyword) => text.includes(keyword));
    });
    if (byKeywords.length > 0) candidates = byKeywords;
  }

  const chosen = candidates[0];
  if (chosen === undefined) return null;
  const src = artCropOf(chosen);
  if (src === undefined) return null;
  return {
    src,
    alt: `${card.name} illustration`,
    ...(origin === 'official' ? { origin: 'official' as const } : {}),
  };
}

/**
 * Wraps an `ArtResolver` so token cards absent from the set's own manifest
 * fall back to staged official token printings.
 */
export function withTokenArtFallback(
  base: ArtResolver,
  tokens: readonly PrintedTokenPrinting[],
  origin?: SetOrigin,
): ArtResolver {
  if (tokens.length === 0) return base;
  return (card, copy = 0) => {
    const primary = base(card, copy);
    if (primary !== null && primary.src.length > 0) return primary;
    if (!isTokenCard(card)) return primary;
    return tokenPrintingArt(card, tokens, origin) ?? primary;
  };
}

/**
 * Composes two art resolvers, taking `primary` when it supplies a non-empty
 * image and `fallback` otherwise.
 */
export function composeArtResolvers(primary: ArtResolver, fallback: ArtResolver | null): ArtResolver {
  if (fallback === null) return primary;
  return (card, copy = 0) => {
    const first = primary(card, copy);
    if (first !== null && first.src.length > 0) return first;
    const second = fallback(card, copy);
    return second !== null && second.src.length > 0 ? second : first;
  };
}

/**
 * Ordered, deduplicated staged token-sheet URLs for an official set or native
 * table. The active set's own `t<set>` sheet always leads so set-matched token
 * art wins before cross-set fallbacks.
 */
export function officialTokenSheetUrls(
  printedRows: readonly PrintedFormatRow[],
  stem: string | null | undefined,
  legacyCubeTokensUrl: string | undefined,
  officialTokensUrl?: string | undefined,
): readonly string[] {
  const urls: string[] = [];
  const push = (url: string | undefined): void => {
    if (url !== undefined && url.length > 0 && !urls.includes(url)) urls.push(url);
  };
  const targetId = stem?.trim().toLocaleLowerCase();
  if (targetId !== undefined && targetId.length > 0) {
    push(printedRows.find((row) => row.id.toLocaleLowerCase() === targetId)?.tokenPrintingsUrl);
  }
  push(legacyCubeTokensUrl);
  for (const id of FALLBACK_FORMAT_IDS) {
    push(printedRows.find((row) => row.id === id)?.tokenPrintingsUrl);
  }
  for (const row of printedRows) {
    push(row.tokenPrintingsUrl);
  }
  push(officialTokensUrl);
  return urls;
}
