/**
 * Build-time art completeness gate for packaged native & external web bundles.
 *
 * Walks every playable card and every `createToken` producer across bundled
 * official DSL sets and compiled Momir, plus all staged official token sheets
 * and printed catalogs, using the exact same `tokenPrintingArt` and alias
 * resolution rules the UI uses at runtime. Fails the build before a release
 * can ship with `Art Pending` on any bundled card or token.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tokenCard, type Card, type TokenSpec } from '@mtg/dsl';
import { parsePrintedTokenPrintings, type PrintedTokenPrinting } from '@mtg/printed-card';
import { backFaceNamesOf } from '../src/lab/art-manifest';
import { MOMIR_AVATAR_ART_URL } from '../src/lab/compiled-momir';
import { PrintedFormatIndexSchema, type PrintedFormatRow } from '../src/lab/printed-format';
import { readSetIndex } from '../src/lab/set-index';
import { OFFICIAL_TOKENS_URL, officialTokenSheetUrls, tokenPrintingArt } from '../src/lab/token-art';

const SCRYFALL_API_ART_CROP =
  /^https:\/\/api\.scryfall\.com\/cards\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\?(.+)$/i;

export interface BundleArtAuditOptions {
  readonly clientDir: string;
  readonly printedArtAliases?: Readonly<Record<string, string>>;
  /** Require every bundled DSL/Momir card and token art href to resolve to a local file in `clientDir`. */
  readonly requireLocal?: boolean;
}

export interface BundleArtAuditSummary {
  readonly momirCards: number;
  readonly dslSets: number;
  readonly tokenProducersChecked: number;
  readonly tokenSheetsLoaded: number;
  readonly printedCatalogsChecked: number;
}

export interface BundleArtAuditResult {
  readonly ok: boolean;
  readonly summary: BundleArtAuditSummary;
  readonly issues: readonly string[];
}

function buildAliasLookup(aliases: Readonly<Record<string, string>> | undefined): (href: string) => string {
  if (aliases === undefined) return (href) => href;
  const byBare = new Map<string, string>();
  for (const [key, value] of Object.entries(aliases)) {
    const bare = key.split('?')[0];
    if (bare !== undefined && !byBare.has(bare)) byBare.set(bare, value);
  }
  const lookup = (href: string): string | undefined => {
    const direct = aliases[href];
    if (direct !== undefined) return direct;
    const bare = href.split('?')[0];
    return bare === undefined ? undefined : byBare.get(bare);
  };
  return (href: string): string => {
    const direct = lookup(href);
    if (direct !== undefined) return direct;
    const match = SCRYFALL_API_ART_CROP.exec(href);
    if (match === null) return href;
    const uuid = match[1]!.toLowerCase();
    const params = new URLSearchParams(match[2]!);
    if (params.get('format') !== 'image' || params.get('version') !== 'art_crop') return href;
    const face = params.get('face') === 'back' ? 'back' : 'front';
    const cdn = `https://cards.scryfall.io/art_crop/${face}/${uuid[0]!}/${uuid[1]!}/${uuid}.jpg`;
    return lookup(cdn) ?? cdn;
  };
}

function isRemoteHref(href: string): boolean {
  return /^https?:\/\//i.test(href);
}

function collectCreateTokenSpecs(cards: readonly unknown[]): Array<{ cardName: string; spec: TokenSpec }> {
  const found: Array<{ cardName: string; spec: TokenSpec }> = [];
  const walk = (node: unknown, cardName: string): void => {
    if (node === null || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item, cardName);
      return;
    }
    const rec = node as Record<string, unknown>;
    if (rec['kind'] === 'createToken' && rec['token'] !== null && typeof rec['token'] === 'object') {
      found.push({ cardName, spec: rec['token'] as TokenSpec });
    }
    for (const value of Object.values(rec)) walk(value, cardName);
  };
  for (const entry of cards) {
    const name =
      entry !== null &&
      typeof entry === 'object' &&
      typeof (entry as Record<string, unknown>)['name'] === 'string'
        ? ((entry as Record<string, unknown>)['name'] as string)
        : 'unknown card';
    walk(entry, name);
  }
  return found;
}

function readJson<T>(filePath: string): T {
  return JSON.parse(readFileSync(filePath, 'utf8')) as T;
}

export function auditBundleArt(options: BundleArtAuditOptions): BundleArtAuditResult {
  const { clientDir, printedArtAliases, requireLocal = printedArtAliases !== undefined } = options;
  const issues: string[] = [];
  const resolveHref = buildAliasLookup(printedArtAliases);

  const receiptPath = join(clientDir, 'client-build.json');
  const bundledPaths = new Set<string>();
  if (existsSync(receiptPath)) {
    const receipt = readJson<{ files?: Array<{ path: string }> }>(receiptPath);
    for (const file of receipt.files ?? []) bundledPaths.add(file.path);
  }

  const localExists = (rel: string): boolean => {
    const normalized = rel.replace(/^\//, '');
    if (bundledPaths.size > 0 && !bundledPaths.has(normalized)) return false;
    return existsSync(join(clientDir, normalized));
  };

  // 1. Verify every alias target exists in the bundle
  if (printedArtAliases !== undefined) {
    const checkedTargets = new Set<string>();
    for (const target of Object.values(printedArtAliases)) {
      if (checkedTargets.has(target)) continue;
      checkedTargets.add(target);
      if (!localExists(target)) {
        issues.push(`Localized art alias target missing from bundle: ${target}`);
      }
    }
  }

  // 2. Load printed format rows & cached token sheets
  let printedRows: readonly PrintedFormatRow[] = [];
  const formatsIndexPath = join(clientDir, 'formats', 'index.json');
  if (existsSync(formatsIndexPath)) {
    const parsed = PrintedFormatIndexSchema.safeParse(readJson<unknown>(formatsIndexPath));
    if (parsed.success) printedRows = parsed.data.formats;
    else issues.push(`Invalid formats/index.json: ${parsed.error.issues[0]?.message ?? 'schema error'}`);
  }

  const legacyCubeTokensUrl = existsSync(join(clientDir, 'legacy-cube-2021-token-printings-v1.json'))
    ? 'legacy-cube-2021-token-printings-v1.json'
    : undefined;
  const officialTokensUrl = existsSync(join(clientDir, OFFICIAL_TOKENS_URL))
    ? OFFICIAL_TOKENS_URL
    : undefined;

  const sheetCache = new Map<string, readonly PrintedTokenPrinting[]>();
  const loadSheet = (rel: string): readonly PrintedTokenPrinting[] => {
    const cached = sheetCache.get(rel);
    if (cached !== undefined) return cached;
    const full = join(clientDir, rel);
    if (!existsSync(full)) {
      sheetCache.set(rel, []);
      return [];
    }
    const parsed = parsePrintedTokenPrintings(readJson<unknown>(full));
    for (const tok of parsed.tokens) {
      const crop = tok.art.status === 'available' ? tok.art.images[0]?.uris['art_crop'] : undefined;
      if (crop === undefined || crop.length === 0) {
        issues.push(`Token printing missing art_crop in ${rel}: ${tok.name} (${tok.physicalId})`);
      }
    }
    sheetCache.set(rel, parsed.tokens);
    return parsed.tokens;
  };

  const loadTokenPoolFor = (stem: string | null): readonly PrintedTokenPrinting[] => {
    const urls = officialTokenSheetUrls(printedRows, stem, legacyCubeTokensUrl, officialTokensUrl);
    return urls.flatMap(loadSheet);
  };

  const verifyHref = (href: string, label: string): void => {
    const resolved = resolveHref(href);
    if (isRemoteHref(resolved)) {
      if (requireLocal) {
        issues.push(`Unlocalized remote art for ${label}: ${resolved}`);
      }
      return;
    }
    if (!localExists(resolved)) {
      issues.push(`Missing local art file for ${label}: ${resolved}`);
    }
  };

  let tokenProducersChecked = 0;
  const checkTokenProducers = (
    sourceLabel: string,
    cards: readonly unknown[],
    tokens: readonly PrintedTokenPrinting[],
  ): void => {
    for (const { cardName, spec } of collectCreateTokenSpecs(cards)) {
      tokenProducersChecked++;
      const tc = tokenCard(spec);
      const hit = tokenPrintingArt(tc, tokens, 'official');
      if (hit === null || hit.src.length === 0) {
        issues.push(`Missing token art in ${sourceLabel}: ${tc.name} (from ${cardName})`);
        continue;
      }
      verifyHref(hit.src, `${sourceLabel} token "${tc.name}" (from ${cardName})`);
    }
  };

  const auditArtMapBundle = (
    sourceLabel: string,
    cards: readonly Card[],
    artMap: Readonly<Record<string, string>>,
    backArtMap: Readonly<Record<string, string>> | undefined,
    fallbackByName: boolean,
  ): void => {
    const byName = new Map<string, string>();
    const backByName = new Map<string, string>();
    if (fallbackByName) {
      for (const card of cards) {
        const u = artMap[card.id];
        if (u !== undefined && u.length > 0 && !byName.has(card.name.toLocaleLowerCase())) {
          byName.set(card.name.toLocaleLowerCase(), u);
        }
        const b = backArtMap?.[card.id];
        if (b !== undefined && b.length > 0 && !backByName.has(card.name.toLocaleLowerCase())) {
          backByName.set(card.name.toLocaleLowerCase(), b);
        }
      }
    }
    for (const card of cards) {
      const href = artMap[card.id] ?? byName.get(card.name.toLocaleLowerCase());
      if (href === undefined || href.length === 0) {
        issues.push(`Missing ${sourceLabel} card art: ${card.name} (${card.id})`);
      } else {
        verifyHref(href, `${sourceLabel} card "${card.name}"`);
      }
      if (backFaceNamesOf(card).length > 0) {
        const backHref = backArtMap?.[card.id] ?? backByName.get(card.name.toLocaleLowerCase());
        if (backHref === undefined || backHref.length === 0) {
          issues.push(`Missing ${sourceLabel} DFC back-face art: ${card.name} (${card.id})`);
        } else {
          verifyHref(backHref, `${sourceLabel} card "${card.name}" back face`);
        }
      }
    }
    for (const [id, backHref] of Object.entries(backArtMap ?? {})) {
      if (backHref.length > 0) {
        verifyHref(backHref, `${sourceLabel} backArt (${id})`);
      }
    }
  };

  // 3. Audit compiled Momir cards, avatar, and token producers
  let momirCards = 0;
  const momirPath = join(clientDir, 'compiled-momir.json');
  if (existsSync(momirPath)) {
    const momir = readJson<{
      cards?: Card[];
      art?: Record<string, string>;
      backArt?: Record<string, string>;
    }>(momirPath);
    const cards = momir.cards ?? [];
    momirCards = cards.length;
    auditArtMapBundle('Momir', cards, momir.art ?? {}, momir.backArt, true);
    verifyHref(MOMIR_AVATAR_ART_URL, 'Momir Vig avatar');
    checkTokenProducers('momir', cards, loadTokenPoolFor(null));
  }

  // 3b. Audit compiled Battle Box presets, lands, and token producers
  const battleBoxPath = join(clientDir, 'compiled-battle-box.json');
  if (existsSync(battleBoxPath)) {
    const battleBox = readJson<{
      lands?: Card[];
      presets?: Array<{ name?: string; cards?: Card[] }>;
      art?: Record<string, string>;
      backArt?: Record<string, string>;
    }>(battleBoxPath);
    const allCards = [
      ...(battleBox.lands ?? []),
      ...(battleBox.presets ?? []).flatMap((preset) => preset.cards ?? []),
    ];
    auditArtMapBundle('Battle Box', allCards, battleBox.art ?? {}, battleBox.backArt, false);
    checkTokenProducers('battle-box', allCards, loadTokenPoolFor(null));
  }

  // 3c. Audit compiled Historical decks
  const historicalPath = join(clientDir, 'compiled-historical-decks.json');
  if (existsSync(historicalPath)) {
    const historical = readJson<{
      cards?: Card[];
      art?: Record<string, string>;
      backArt?: Record<string, string>;
    }>(historicalPath);
    const cards = historical.cards ?? [];
    auditArtMapBundle('Historical', cards, historical.art ?? {}, historical.backArt, true);
    checkTokenProducers('historical', cards, loadTokenPoolFor(null));
  }

  // 4. Audit official DSL sets in sets/index.json
  let dslSets = 0;
  const setsIndexPath = join(clientDir, 'sets', 'index.json');
  if (existsSync(setsIndexPath)) {
    const parsedIndex = readSetIndex(readJson<unknown>(setsIndexPath), 'sets/index.json');
    if (parsedIndex.ok) {
      for (const row of parsedIndex.index.sets) {
        if (row.origin !== 'official') continue;
        // Skip reduced-only dev sets that have neither full Limited nor qualified Constructed play.
        if (row.reduced && row.nativeConstructedInventoryUrl === undefined) continue;
        dslSets++;
        const setTokens = loadTokenPoolFor(row.stem);
        const setCards: unknown[] = [];

        if (!row.reduced && existsSync(join(clientDir, row.setUrl))) {
          const setDoc = readJson<{ cards?: Array<{ id: string; name: string }> }>(
            join(clientDir, row.setUrl),
          );
          const cards = setDoc.cards ?? [];
          setCards.push(...cards);
          if (row.artUrl !== undefined && existsSync(join(clientDir, row.artUrl))) {
            const artDoc = readJson<{ art?: Record<string, Array<{ href: string }>> }>(
              join(clientDir, row.artUrl),
            );
            const map = artDoc.art ?? {};
            for (const card of cards) {
              const entries = map[card.id];
              if (!Array.isArray(entries) || entries.length === 0 || !entries[0]?.href) {
                issues.push(`Missing DSL card art in ${row.stem}: ${card.name} (${card.id})`);
              } else {
                for (const entry of entries) {
                  if (entry?.href) {
                    verifyHref(entry.href, `${row.stem} card "${card.name}"`);
                  }
                }
                if (backFaceNamesOf(card as Card).length > 0 && (!entries[1]?.href || entries.length < 2)) {
                  issues.push(`Missing DFC back-face art in ${row.stem}: ${card.name} (${card.id})`);
                }
              }
            }
          }
        }

        const commanderTableRel = row.commanderTableUrl ?? `sets/${row.stem}/commander-table.json`;
        const commanderTableFull = join(clientDir, commanderTableRel);
        if (existsSync(commanderTableFull)) {
          const table = readJson<{
            decks?: Array<{
              commander?: Card;
              alternativeCommanders?: Card[];
              cards?: Card[];
            }>;
            art?: Record<string, string>;
            backArt?: Record<string, string>;
          }>(commanderTableFull);
          const tableCards = (table.decks ?? []).flatMap((deck) => [
            ...(deck.commander === undefined ? [] : [deck.commander]),
            ...(deck.alternativeCommanders ?? []),
            ...(deck.cards ?? []),
          ]);
          auditArtMapBundle(`Commander (${row.stem})`, tableCards, table.art ?? {}, table.backArt, false);
        }

        if (
          row.nativeConstructedSetUrl !== undefined &&
          (row.reduced || row.nativeConstructedSetUrl !== row.setUrl) &&
          existsSync(join(clientDir, row.nativeConstructedSetUrl))
        ) {
          const compiled = readJson<{ cards?: unknown[] }>(join(clientDir, row.nativeConstructedSetUrl));
          if (Array.isArray(compiled.cards)) setCards.push(...compiled.cards);
        }

        if (
          row.nativeConstructedInventoryUrl !== undefined &&
          existsSync(join(clientDir, row.nativeConstructedInventoryUrl))
        ) {
          const constructedDfcNames = new Set<string>();
          for (const compiledCard of setCards) {
            const dslCard = compiledCard as Card;
            const backNames = backFaceNamesOf(dslCard);
            if (backNames.length > 0) {
              constructedDfcNames.add(dslCard.name);
              constructedDfcNames.add(`${dslCard.name} // ${backNames.join(' // ')}`);
            }
          }
          const inv = readJson<{
            formats?: Array<{
              decks?: Array<{
                cards?: Array<{
                  name: string;
                  art?: { images?: Array<{ face?: unknown; uris?: { art_crop?: string } }> };
                }>;
              }>;
            }>;
          }>(join(clientDir, row.nativeConstructedInventoryUrl));
          for (const fmt of inv.formats ?? []) {
            for (const deck of fmt.decks ?? []) {
              for (const card of deck.cards ?? []) {
                const images = card.art?.images ?? [];
                const crop = images[0]?.uris?.art_crop;
                if (crop === undefined || crop.length === 0) {
                  issues.push(`Missing Constructed inventory art in ${row.stem}: ${card.name}`);
                } else {
                  for (const image of images) {
                    const imgCrop = image?.uris?.art_crop;
                    if (imgCrop !== undefined && imgCrop.length > 0) {
                      verifyHref(imgCrop, `${row.stem} constructed card "${card.name}"`);
                    }
                  }
                  const isDfcCard =
                    constructedDfcNames.has(card.name) ||
                    images.some(
                      (img) =>
                        img?.face === 0 || img?.face === 1 || img?.face === 'front' || img?.face === 'back',
                    );
                  if (
                    isDfcCard &&
                    (!images.some((img) => img?.uris?.art_crop && img !== images[0]) || images.length < 2)
                  ) {
                    issues.push(
                      `Missing Constructed inventory DFC back-face art in ${row.stem}: ${card.name}`,
                    );
                  }
                }
              }
            }
          }
        }

        checkTokenProducers(`set:${row.stem}`, setCards, setTokens);
      }
    }
  }

  // 5. Audit staged printed catalogs (every card has a Scryfall art_crop URI)
  let printedCatalogsChecked = 0;
  const catalogPaths = new Set<string>();
  for (const row of printedRows) {
    for (const catalog of row.catalogs) catalogPaths.add(catalog.url);
  }
  if (existsSync(join(clientDir, 'legacy-cube-2021-card-catalog-v1.json'))) {
    catalogPaths.add('legacy-cube-2021-card-catalog-v1.json');
  }
  for (const rel of catalogPaths) {
    const full = join(clientDir, rel);
    if (!existsSync(full)) continue;
    printedCatalogsChecked++;
    const doc = readJson<{
      cards?: Array<{
        name: string;
        art?: { status?: string; images?: Array<{ uris?: { art_crop?: string } }> };
      }>;
    }>(full);
    for (const card of doc.cards ?? []) {
      const crop = card.art?.status === 'available' ? card.art.images?.[0]?.uris?.art_crop : undefined;
      if (crop === undefined || crop.length === 0) {
        issues.push(`Printed catalog card missing art_crop in ${rel}: ${card.name}`);
      }
    }
  }

  const dedupedIssues = [...new Set(issues)];
  return {
    ok: dedupedIssues.length === 0,
    summary: {
      momirCards,
      dslSets,
      tokenProducersChecked,
      tokenSheetsLoaded: sheetCache.size,
      printedCatalogsChecked,
    },
    issues: dedupedIssues,
  };
}

export function assertBundleArtComplete(options: BundleArtAuditOptions): BundleArtAuditSummary {
  const result = auditBundleArt(options);
  if (!result.ok) {
    const preview = result.issues
      .slice(0, 12)
      .map((line) => `  - ${line}`)
      .join('\n');
    const extra = result.issues.length > 12 ? `\n  ... and ${String(result.issues.length - 12)} more` : '';
    throw new Error(
      `Bundle art completeness check failed (${String(result.issues.length)} issue(s)):\n${preview}${extra}\n` +
        'Run `npm run native:ios:localize-art` to fetch and localize missing art.',
    );
  }
  return result.summary;
}
