/**
 * How the page reads a staged art manifest, and what it does with a bad one.
 *
 * the art pipeline writes the document beside the rasters it generates; `npm run play`
 * stages both and this page reads it. The two sides still cannot share an
 * import — the art pipeline runs headless, reaches image backends and the filesystem,
 * and carries `better-sqlite3` through `@mtg/data`, so a browser bundle may
 * never name it — but they no longer restate the shape at each other. The
 * document is declared once in `@mtg/render-spec/src/art-manifest.ts`, which
 * every reader can import because it reaches nothing heavier than `@mtg/dsl`
 * (`mtg-sn68`). What is left here is the *reading*: a result instead of a
 * throw, one sentence when the file is wrong, and the resolver that picks which
 * illustration a given object gets.
 *
 * A card with no entry is not an error. It renders the pending frame, which is
 * the governance rule the art slot exists for: an unfinished surface announces
 * itself, so a set half-way through its art run is self-describing.
 */
import type { Card as DslCard } from '@mtg/dsl';
import { hasTransformBackFace, modalBackFaceOf, modalLandFaceOf, transformedBackFaceOf } from '@mtg/dsl';
import {
  ART_MANIFEST_VERSION,
  ART_MANIFEST_VERSION_SINGLE,
  ArtManifestSchema,
  ArtManifestV1Schema,
  migrateArtManifestV1,
  type ArtManifest,
  type ArtManifestEntry,
} from '@mtg/render-spec';
import type { CardArt } from '../card/ArtSlot';
import type { NativeConstructedInventory } from './native-constructed';
import type { SetOrigin } from './set-origin';

declare const __MTG_PRINTED_ART_ALIASES__: Readonly<Record<string, string>>;

const SCRYFALL_API_ART_CROP =
  /^https:\/\/api\.scryfall\.com\/cards\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\?(.+)$/i;

function aliasLookup(href: string): string | undefined {
  if (typeof __MTG_PRINTED_ART_ALIASES__ === 'undefined') return undefined;
  const direct = __MTG_PRINTED_ART_ALIASES__[href];
  if (direct !== undefined) return direct;
  const bare = href.split('?')[0];
  if (bare === undefined) return undefined;
  for (const [key, value] of Object.entries(__MTG_PRINTED_ART_ALIASES__)) {
    if (key.split('?')[0] === bare) return value;
  }
  return undefined;
}

/**
 * Rewrites Scryfall's rate-limited REST image redirect URL
 * (`api.scryfall.com/cards/<id>?format=image&version=art_crop`) directly to
 * Scryfall's image CDN (`cards.scryfall.io/art_crop/…`) and honors localized
 * offline aliases when bundled.
 */
export function resolveArtHref(href: string): string {
  const direct = aliasLookup(href);
  if (direct !== undefined) return direct;
  const match = SCRYFALL_API_ART_CROP.exec(href);
  if (match === null) return href;
  const uuid = match[1]!.toLowerCase();
  const params = new URLSearchParams(match[2]!);
  if (params.get('format') !== 'image' || params.get('version') !== 'art_crop') return href;
  const face = params.get('face') === 'back' ? 'back' : 'front';
  const cdn = `https://cards.scryfall.io/art_crop/${face}/${uuid[0]!}/${uuid[1]!}/${uuid}.jpg`;
  return aliasLookup(cdn) ?? cdn;
}

export { ART_MANIFEST_VERSION, ART_MANIFEST_VERSION_SINGLE };
export type { ArtManifest, ArtManifestEntry };

/** The document's own `formatVersion`, when it names one as a number. */
function formatVersionOf(value: unknown): number | undefined {
  if (typeof value !== 'object' || value === null || !('formatVersion' in value)) return undefined;
  const version = (value as { formatVersion: unknown }).formatVersion;
  return typeof version === 'number' ? version : undefined;
}

/**
 * Resolves art for a card, or `null` when the set has none for it yet.
 *
 * `copy` distinguishes one printing of a card from another at the same table:
 * the fifth Swamp is copy 4 and gets the picture copy 4 is owed. Optional
 * because most callers draw a card once — the Cards gallery, a deck tile, a
 * stack entry — and one drawing has no copies to tell apart.
 */
export type ArtResolver = (card: DslCard, copy?: number) => CardArt | null;

export type ArtManifestResult =
  { readonly ok: true; readonly manifest: ArtManifest } | { readonly ok: false; readonly message: string };

/**
 * Parses an art manifest, or says what is wrong with it in one sentence.
 *
 * A result rather than a throw, for the reason the deck reader gives: the
 * launcher prints the message and carries on without art, and a raw `ZodError`
 * is not a sentence anyone wants in a terminal.
 *
 * Strictly the current format, and deliberately: everything this reader sees has
 * been staged by a launcher, so a card has exactly one encoding by the time the
 * page opens. `readMigratedArtManifest` below is where an older file is
 * accepted, and it is not this function because a browser that quietly reads two
 * encodings is a browser where the staged file's shape is no longer knowable.
 */
export function readArtManifest(value: unknown, source: string): ArtManifestResult {
  const parsed = ArtManifestSchema.safeParse(value);
  if (parsed.success) return { ok: true, manifest: parsed.data };
  const issue = parsed.error.issues[0];
  const where = issue === undefined || issue.path.length === 0 ? '' : ` at \`${issue.path.join('.')}\``;
  const why = issue?.message ?? 'did not match the art manifest schema';
  return {
    ok: false,
    message:
      `${source} is not an art manifest this build can read${where}: ${why}. ` +
      'Rebuild it with `npm run art -- generate --set <set.json> --out <dir>`.',
  };
}

/**
 * The same read, plus the one-pass conversion from the format this one replaced.
 *
 * For the staging boundary rather than the page. A format-1 file used to fail
 * `readArtManifest`'s version literal exactly like a corrupt one and be told to
 * rebuild with `art generate` — advice to spend money on an image backend to
 * reproduce rasters that already exist, and every format-1 manifest this project
 * wrote sits beside paid renders. The conversion reaches no backend and no
 * network, so refusing was never the cheaper answer.
 *
 * Converting here rather than in `readArtManifest` is what keeps the page's
 * one-encoding property: the launcher migrates on read and stages format 2, so
 * the browser still only ever sees one shape.
 *
 * Which of the two ways it failed matters to whoever reads the message, so the
 * refusal says so: a document naming an older version that still cannot be
 * converted is broken in its own shape, and only then is a rebuild the answer.
 */
export function readMigratedArtManifest(value: unknown, source: string): ArtManifestResult {
  const older = ArtManifestV1Schema.safeParse(value);
  if (older.success) return { ok: true, manifest: migrateArtManifestV1(older.data) };

  const version = formatVersionOf(value);
  if (version !== undefined && version < ART_MANIFEST_VERSION) {
    const issue = older.error.issues[0];
    const why = issue?.message ?? 'did not match that format either';
    return {
      ok: false,
      message:
        `${source} names formatVersion ${String(version)}, which this build migrates for free, but the ` +
        `document does not match that format: ${why}. So it is broken rather than merely old. ` +
        'Rebuild it with `npm run art -- generate --set <set.json> --out <dir>`.',
    };
  }
  return readArtManifest(value, source);
}

/**
 * Which of a card's illustrations copy number `copy` shows.
 *
 * Round-robin, and that is the spread rule: copy 0 takes the first picture, copy
 * 1 the second, copy 5 of three pictures takes the third again. Over any run of
 * consecutive copies the illustrations come out balanced to within one, so a
 * deck's Swamps use every Swamp art it has rather than landing on one five times
 * — which is what a hash of the object id would do often enough to notice, since
 * a hash is uniform per draw and says nothing about the draws beside it.
 *
 * It decides nothing on its own: `copy` is supplied by the caller and has to be
 * stable for the life of the permanent, which is `routes/play/position.ts`'s
 * job. Nothing here calls a clock or a random source, so a replayed game paints
 * the board the game painted.
 */
export function pickVariant<T>(variants: readonly T[], copy: number): T | null {
  if (variants.length === 0) return null;
  const index = ((copy % variants.length) + variants.length) % variants.length;
  return variants[index] ?? null;
}

/**
 * Whether this card's illustrations rotate, or whether it has one preferred picture.
 *
 * Only basic lands rotate. That is the whole rule, and it is narrower than the
 * one that shipped first: `pickVariant` was applied to every card with more than
 * one entry, so a creature collated from three runs showed all three pictures
 * across a game, including the one somebody had already decided against. A real
 * set prints five Swamps and one Deathbringer, and the manifest's several
 * entries for a named card are *candidates* rather than printings — the reason
 * `data/art-preferences/` exists at all is that somebody is expected to choose
 * between them.
 *
 * `basicLandType` rather than the `basic` supertype, because that is the field
 * `@mtg/dsl`'s `setBasics` already identifies a set's basics by, and a second
 * derivation of "is this a Swamp" is a second chance to disagree with the one
 * that mints the card and keys the manifest.
 */
export function rotatesIllustrations(card: DslCard): boolean {
  return card.kind === 'land' && card.basicLandType !== undefined;
}

/**
 * The one illustration a given copy of a card draws.
 *
 * A named card draws position zero every time, whatever copy it is. Position
 * zero is the *preferred* picture rather than merely the first on disk: the
 * launcher reorders each card's list by `data/art-preferences/<set>.json` before
 * staging it (`tools/art-preference-order.ts`), so a recorded pick leads the
 * list and a card nobody has an opinion about keeps the collation's own order,
 * which is deterministic and never drawn.
 *
 * A basic land keeps the round-robin, which is what `copy` was computed for.
 */
export function selectIllustration<T>(card: DslCard, variants: readonly T[], copy: number): T | null {
  if (!rotatesIllustrations(card)) return variants[0] ?? null;
  return pickVariant(variants, copy);
}

/**
 * A resolver over a validated manifest — the `artFor` the card view takes.
 *
 * The manifest speaks `href` because it is the wire format both renderers read;
 * this page speaks `src` because it renders an `<img>`. The conversion is here
 * so neither the manifest nor the component has to know about the other. Official
 * reduced cards also retain the set's declared origin, even without an image:
 * an empty src draws the pending frame without losing its printed geometry.
 */
const BASIC_LAND_ART_KEY = /^[a-z0-9]+-(plains|island|swamp|mountain|forest)$/;

function dfcAltTitle(alt: string): string {
  return alt.replace(/\s+illustration.*$/i, '').trim();
}

function isTransformedBackFaceCard(card: DslCard, entries: readonly ArtManifestEntry[]): boolean {
  const title = dfcAltTitle(entries[0]?.alt ?? '');
  const parts = title.split(' // ');
  if (parts.length < 2) return false;
  const backName = parts.slice(1).join(' // ').trim().toLocaleLowerCase();
  const cardName = card.name.trim().toLocaleLowerCase();
  return backName.length > 0 && cardName === backName;
}

function dfcFacePair(
  variants: readonly ArtManifestEntry[],
): { readonly front: ArtManifestEntry; readonly back: ArtManifestEntry } | null {
  if (variants.length < 2) return null;
  const explicitFront = variants.find((entry) => /\bfront face\b/i.test(entry.alt));
  const explicitBack = variants.find((entry) => /\bback face\b/i.test(entry.alt));
  if (explicitFront !== undefined && explicitBack !== undefined) {
    return { front: explicitFront, back: explicitBack };
  }
  const first = variants[0];
  const second = variants[1];
  if (first !== undefined && second !== undefined && dfcAltTitle(first.alt).includes(' // ')) {
    return { front: first, back: second };
  }
  return null;
}

export function artResolver(manifest: ArtManifest | null, origin: SetOrigin = 'custom'): ArtResolver {
  const entries = Object.entries(manifest?.art ?? {});
  const byId = new Map(entries);
  const basicFallbackByType = new Map<string, readonly ArtManifestEntry[]>();
  for (const [id, cardVariants] of entries) {
    const match = BASIC_LAND_ART_KEY.exec(id);
    if (match?.[1] === undefined || cardVariants.length === 0) continue;
    if (!basicFallbackByType.has(match[1])) {
      basicFallbackByType.set(match[1], cardVariants);
    }
  }
  return (card, copy = 0) => {
    const direct = byId.get(card.id);
    const variants =
      direct !== undefined && direct.length > 0
        ? direct
        : rotatesIllustrations(card) && card.kind === 'land' && card.basicLandType !== undefined
          ? (basicFallbackByType.get(card.basicLandType.toLowerCase()) ?? [])
          : [];
    const dfcPair = rotatesIllustrations(card) ? null : dfcFacePair(variants);
    if (dfcPair !== null) {
      const flipped = isTransformedBackFaceCard(card, variants);
      const primary = flipped ? dfcPair.back : dfcPair.front;
      const secondary = flipped ? dfcPair.front : dfcPair.back;
      const backArt = {
        src: resolveArtHref(secondary.href),
        alt: secondary.alt,
        ...(origin === 'official' ? { origin: 'official' as const } : {}),
      };
      if (copy === 1) return backArt;
      return {
        src: resolveArtHref(primary.href),
        alt: primary.alt,
        ...(origin === 'official' ? { origin: 'official' as const } : {}),
        backArt,
      };
    }
    const entry = selectIllustration(card, variants, copy);
    const src = entry === null ? '' : resolveArtHref(entry.href);
    if (origin === 'official') {
      return { src, alt: entry?.alt ?? '', origin };
    }
    return entry === null ? null : { src, alt: entry.alt };
  };
}

export function backFaceNamesOf(card: DslCard): readonly string[] {
  const transformed =
    hasTransformBackFace(card) || (card.kind === 'battle' && card.backFace !== undefined)
      ? transformedBackFaceOf(card)
      : null;
  const candidates = [transformed, modalLandFaceOf(card), modalBackFaceOf(card)];
  const names: string[] = [];
  const front = card.name.trim();
  for (const candidate of candidates) {
    const name = candidate?.name.trim();
    if (name !== undefined && name.length > 0 && name !== front && !names.includes(name)) {
      names.push(name);
    }
  }
  return names;
}

export interface ArtMapFallbackOptions {
  readonly backArtById?: Readonly<Record<string, string>> | null | undefined;
  readonly backArtByName?: Readonly<Record<string, string>> | null | undefined;
  readonly frontNameByBackName?: Readonly<Record<string, string>> | null | undefined;
}

export interface CardArtMaps {
  readonly artByName: Readonly<Record<string, string>>;
  readonly backArtByName: Readonly<Record<string, string>>;
  readonly frontNameByBackName: Readonly<Record<string, string>>;
}

/**
 * Builds front-name, back-face-name, and transformed-back-face lookup tables
 * from a card pool and its `art` / `backArt` id maps for `withArtMapFallback`.
 */
export function artMapsFromCards(
  cards: readonly DslCard[],
  artMap: Readonly<Record<string, string>> | null | undefined,
  backArtMap?: Readonly<Record<string, string>> | null,
): CardArtMaps | null {
  if ((artMap === null || artMap === undefined) && (backArtMap === null || backArtMap === undefined)) {
    return null;
  }
  const artByName: Record<string, string> = {};
  const backArtByName: Record<string, string> = {};
  const frontNameByBackName: Record<string, string> = {};
  for (const card of cards) {
    const frontKey = card.name.trim().toLocaleLowerCase();
    const frontUri = artMap?.[card.id];
    if (frontUri !== undefined && frontUri.length > 0 && artByName[frontKey] === undefined) {
      artByName[frontKey] = frontUri;
    }
    const backNames = backFaceNamesOf(card);
    const backUri = backArtMap?.[card.id];
    if (backUri !== undefined && backUri.length > 0) {
      if (backArtByName[frontKey] === undefined) backArtByName[frontKey] = backUri;
      for (const backName of backNames) {
        const backKey = backName.toLocaleLowerCase();
        if (backArtByName[backKey] === undefined) backArtByName[backKey] = backUri;
      }
    }
    for (const backName of backNames) {
      const backKey = backName.toLocaleLowerCase();
      if (backKey !== frontKey && frontNameByBackName[backKey] === undefined) {
        frontNameByBackName[backKey] = frontKey;
      }
    }
  }
  return { artByName, backArtByName, frontNameByBackName };
}

function stripBackArt(art: CardArt): CardArt {
  if (art.backArt === undefined) return art;
  const { backArt: _omitted, ...rest } = art;
  return rest;
}

function makeCardArt(href: string, alt: string, origin: SetOrigin, backArt?: CardArt): CardArt {
  return {
    src: resolveArtHref(href),
    alt,
    ...(origin === 'official' ? { origin: 'official' as const } : {}),
    ...(backArt === undefined ? {} : { backArt }),
  };
}

function pushUniqueUri(map: Map<string, string[]>, key: string, crop: string): void {
  const existing = map.get(key) ?? [];
  if (!existing.includes(crop)) existing.push(crop);
  map.set(key, existing);
}

/**
 * Wraps an `ArtResolver` so native-constructed cards absent from a partial or
 * missing Limited `art.json` (e.g. SOM's compiled precon cards or M10/M14/DGM)
 * fall back to the Scryfall `art_crop` URIs already carried in the qualified
 * `native-constructed-inventory.json`, honoring localized offline aliases.
 */
export function withNativeInventoryArtFallback(
  base: ArtResolver,
  inventory: NativeConstructedInventory | null,
  origin: SetOrigin = 'official',
): ArtResolver {
  if (inventory === null) return base;
  const frontByName = new Map<string, string[]>();
  const backByName = new Map<string, string[]>();
  const transformedByBackName = new Map<
    string,
    { readonly front: string[]; readonly back: string[]; readonly frontTitle: string }
  >();
  for (const format of inventory.formats) {
    for (const deck of format.decks) {
      for (const entry of deck.cards) {
        if (entry.art.status === 'missing') continue;
        const frontImage =
          entry.art.images.find((candidate) => candidate.face === 0) ??
          entry.art.images.find((candidate) => candidate.face === null) ??
          entry.art.images[0];
        const frontCrop = frontImage?.uris['art_crop'];
        const backCrop = entry.art.images.find((candidate) => candidate.face === 1)?.uris['art_crop'];
        const fullKey = entry.name.trim().toLocaleLowerCase();
        const parts = entry.name
          .split(' // ')
          .map((part) => part.trim())
          .filter((part) => part.length > 0);
        const frontTitle = parts[0] ?? entry.name.trim();
        const frontKey = frontTitle.toLocaleLowerCase();
        const backTitle = parts.length >= 2 ? parts.slice(1).join(' // ') : undefined;
        const backKey = backTitle?.toLocaleLowerCase();
        if (frontCrop !== undefined && frontCrop.length > 0) {
          pushUniqueUri(frontByName, fullKey, frontCrop);
          if (frontKey !== fullKey) pushUniqueUri(frontByName, frontKey, frontCrop);
        }
        if (backCrop !== undefined && backCrop.length > 0) {
          pushUniqueUri(backByName, fullKey, backCrop);
          if (frontKey !== fullKey) pushUniqueUri(backByName, frontKey, backCrop);
          if (backKey !== undefined && backKey !== frontKey) {
            pushUniqueUri(backByName, backKey, backCrop);
            const bucket = transformedByBackName.get(backKey) ?? {
              front: [],
              back: [],
              frontTitle,
            };
            if (frontCrop !== undefined && frontCrop.length > 0 && !bucket.front.includes(frontCrop)) {
              bucket.front.push(frontCrop);
            }
            if (!bucket.back.includes(backCrop)) bucket.back.push(backCrop);
            transformedByBackName.set(backKey, bucket);
          }
        }
      }
    }
  }
  if (frontByName.size === 0 && backByName.size === 0) return base;
  return (card, copy = 0) => {
    const primary = base(card, copy);
    const key = card.name.trim().toLocaleLowerCase();
    const backNames = backFaceNamesOf(card);
    const transformed = backNames.length === 0 ? transformedByBackName.get(key) : undefined;
    if (primary !== null && primary.src.length > 0) {
      if (copy === 1 && !rotatesIllustrations(card) && primary.backArt !== undefined) {
        return primary.backArt;
      }
      if (primary.backArt === undefined && !rotatesIllustrations(card)) {
        const extraBackUri =
          transformed !== undefined
            ? transformed.front[0]
            : (backByName.get(key)?.[0] ??
              backNames.map((name) => backByName.get(name.toLocaleLowerCase())?.[0]).find(Boolean));
        if (extraBackUri !== undefined && extraBackUri.length > 0) {
          const backAlt =
            transformed !== undefined
              ? `${transformed.frontTitle} illustration`
              : `${backNames[0] ?? card.name} illustration`;
          const extraBack = makeCardArt(extraBackUri, backAlt, origin);
          return copy === 1 ? extraBack : { ...primary, backArt: extraBack };
        }
      }
      return primary;
    }
    if (transformed !== undefined) {
      const flippedPrimary = transformed.back[0];
      const flippedBack = transformed.front[0];
      if (copy === 1 && !rotatesIllustrations(card)) {
        return flippedBack === undefined
          ? primary
          : makeCardArt(flippedBack, `${transformed.frontTitle} illustration`, origin);
      }
      if (flippedPrimary === undefined || flippedPrimary.length === 0) return primary;
      const backArt =
        flippedBack === undefined || flippedBack.length === 0
          ? undefined
          : makeCardArt(flippedBack, `${transformed.frontTitle} illustration`, origin);
      return makeCardArt(flippedPrimary, `${card.name} illustration`, origin, backArt);
    }
    const backUri =
      backByName.get(key)?.[0] ??
      backNames.map((name) => backByName.get(name.toLocaleLowerCase())?.[0]).find(Boolean);
    if (copy === 1 && !rotatesIllustrations(card) && backUri !== undefined && backUri.length > 0) {
      return makeCardArt(backUri, `${backNames[0] ?? card.name} illustration`, origin);
    }
    const uris = frontByName.get(key);
    if (uris === undefined || uris.length === 0) return primary;
    const chosen = selectIllustration(card, uris, copy);
    if (chosen === null) return primary;
    const backArt =
      backUri === undefined || backUri.length === 0
        ? undefined
        : makeCardArt(backUri, `${backNames[0] ?? card.name} illustration`, origin);
    return makeCardArt(chosen, `${card.name} illustration`, origin, backArt);
  };
}

/**
 * Wraps an `ArtResolver` so cards absent from `base` (such as the compiled
 * Momir creature pool) fall back to card-id and card-name art URI maps
 * (including transformed/back-face art when supplied), rewriting Scryfall API
 * URLs to the CDN and honoring localized offline aliases.
 */
export function withArtMapFallback(
  base: ArtResolver,
  artById: Readonly<Record<string, string>> | null | undefined,
  origin: SetOrigin = 'official',
  artByName?: Readonly<Record<string, string>> | null,
  options?: ArtMapFallbackOptions,
): ArtResolver {
  const hasIdMap = artById !== null && artById !== undefined;
  const hasNameMap = artByName !== null && artByName !== undefined;
  const backArtById = options?.backArtById ?? null;
  const backArtByName = options?.backArtByName ?? null;
  const frontNameByBackName = options?.frontNameByBackName ?? null;
  const hasBackIdMap = backArtById !== null;
  const hasBackNameMap = backArtByName !== null;
  const hasFrontByBack = frontNameByBackName !== null;
  if (!hasIdMap && !hasNameMap && !hasBackIdMap && !hasBackNameMap) return base;
  return (card, copy = 0) => {
    const primary = base(card, copy);
    const key = card.name.trim().toLocaleLowerCase();
    const backNames = backFaceNamesOf(card);
    const mappedFrontName = hasFrontByBack && backNames.length === 0 ? frontNameByBackName[key] : undefined;
    const isTransformed = mappedFrontName !== undefined && mappedFrontName !== key;

    const lookupUntransformedBackUri = (): string | undefined =>
      (hasBackIdMap ? backArtById[card.id] : undefined) ??
      (hasBackNameMap
        ? (backArtByName[key] ??
          backNames
            .map((name) => backArtByName[name.toLocaleLowerCase()])
            .find((uri): uri is string => uri !== undefined && uri.length > 0))
        : undefined);

    const lookupTransformedFrontUri = (): string | undefined =>
      isTransformed
        ? ((hasIdMap ? artById[card.id] : undefined) ?? (hasNameMap ? artByName[mappedFrontName] : undefined))
        : undefined;

    const lookupTransformedBackUri = (): string | undefined =>
      isTransformed
        ? ((hasBackIdMap ? backArtById[card.id] : undefined) ??
          (hasBackNameMap ? (backArtByName[key] ?? backArtByName[mappedFrontName]) : undefined))
        : undefined;

    if (primary !== null && primary.src.length > 0) {
      if (copy === 1 && !rotatesIllustrations(card) && primary.backArt !== undefined) {
        return primary.backArt;
      }
      if (primary.backArt === undefined && !rotatesIllustrations(card)) {
        const extraBackUri = isTransformed ? lookupTransformedFrontUri() : lookupUntransformedBackUri();
        if (extraBackUri !== undefined && extraBackUri.length > 0) {
          const backAlt = isTransformed
            ? `${mappedFrontName} illustration`
            : `${backNames[0] ?? card.name} illustration`;
          const extraBack = makeCardArt(extraBackUri, backAlt, origin);
          return copy === 1 ? extraBack : { ...primary, backArt: extraBack };
        }
      }
      return primary;
    }

    if (isTransformed) {
      const flippedPrimary = lookupTransformedBackUri();
      const flippedBack = lookupTransformedFrontUri();
      if (copy === 1 && !rotatesIllustrations(card)) {
        return flippedBack === undefined || flippedBack.length === 0
          ? primary
          : makeCardArt(flippedBack, `${mappedFrontName} illustration`, origin);
      }
      if (flippedPrimary === undefined || flippedPrimary.length === 0) return primary;
      const backArt =
        flippedBack === undefined || flippedBack.length === 0
          ? undefined
          : makeCardArt(flippedBack, `${mappedFrontName} illustration`, origin);
      return makeCardArt(flippedPrimary, `${card.name} illustration`, origin, backArt);
    }

    const backUri = lookupUntransformedBackUri();
    if (copy === 1 && !rotatesIllustrations(card) && backUri !== undefined && backUri.length > 0) {
      return makeCardArt(backUri, `${backNames[0] ?? card.name} illustration`, origin);
    }
    const raw = (hasIdMap ? artById[card.id] : undefined) ?? (hasNameMap ? artByName[key] : undefined);
    if (raw === undefined || raw.length === 0) return primary;
    const backArt =
      backUri === undefined || backUri.length === 0
        ? undefined
        : makeCardArt(backUri, `${backNames[0] ?? card.name} illustration`, origin);
    return makeCardArt(raw, `${card.name} illustration`, origin, backArt);
  };
}

function isDoubleFacedCard(card: DslCard): boolean {
  return (
    hasTransformBackFace(card) ||
    (card.kind === 'battle' && card.backFace !== undefined) ||
    modalLandFaceOf(card) !== null ||
    modalBackFaceOf(card) !== null
  );
}

/**
 * Resolves `card`'s illustration and attaches `backArt` for double-faced cards
 * when the underlying resolver provides the companion face at copy index `1`
 * (or via `companionCard`) instead of embedding `backArt` directly.
 */
export function resolveCardArt(
  artFor: ArtResolver | null | undefined,
  card: DslCard,
  copy = 0,
  companionCard?: DslCard,
): CardArt | null {
  if (artFor === null || artFor === undefined) return null;
  const frontArt = artFor(card, copy);
  const cardKey = card.name.trim().toLocaleLowerCase();
  const companionIsFrontOfCard =
    companionCard !== undefined &&
    backFaceNamesOf(companionCard).some((name) => name.toLocaleLowerCase() === cardKey);
  if (companionIsFrontOfCard && companionCard !== undefined) {
    const companionFront = artFor(companionCard, 0);
    if (frontArt !== null && frontArt.src.length > 0 && frontArt.src !== companionFront?.src) {
      if (frontArt.backArt !== undefined) return frontArt;
      if (companionFront !== null && companionFront.src.length > 0) {
        return { ...frontArt, backArt: stripBackArt(companionFront) };
      }
      return frontArt;
    }
    const swappedFromIndex = artFor(companionCard, 1);
    const flippedFront =
      swappedFromIndex !== null &&
      swappedFromIndex.src.length > 0 &&
      swappedFromIndex.src !== companionFront?.src
        ? stripBackArt(swappedFromIndex)
        : companionFront?.backArt !== undefined
          ? stripBackArt(companionFront.backArt)
          : null;
    if (flippedFront !== null && flippedFront.src.length > 0) {
      return companionFront !== null && companionFront.src.length > 0
        ? { ...flippedFront, backArt: stripBackArt(companionFront) }
        : flippedFront;
    }
  }
  if (frontArt === null) return null;
  if (frontArt.backArt !== undefined) return frontArt;
  if (companionCard !== undefined) {
    const companionArt = artFor(companionCard, 0);
    if (companionArt !== null && companionArt.src.length > 0 && companionArt.src !== frontArt.src) {
      return { ...frontArt, backArt: stripBackArt(companionArt) };
    }
  }
  if (!isDoubleFacedCard(card)) return frontArt;
  const backArt = artFor(card, 1);
  if (backArt === null || backArt.src.length === 0 || backArt.src === frontArt.src) {
    return frontArt;
  }
  return { ...frontArt, backArt: stripBackArt(backArt) };
}
