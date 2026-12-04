/**
 * The mana-symbol registry, moved to `@mtg/render-spec` by `mtg-ey09`.
 *
 * Re-exported from here so no module path inside this package changed. It is
 * the largest single piece of the old `card/` directory that is not a UI at
 * all: a table of tokens, the art each resolves to under each symbol set, and
 * the chunker that finds them in a line of rules text.
 */
import { symbolArt } from '@mtg/render-spec';
import type { SymbolArt, SymbolSet } from '@mtg/render-spec';

export {
  DEFAULT_SYMBOL_SET,
  LOCAL_SYMBOL_BASE,
  MAX_GENERIC_SYMBOL,
  PRINTED_SYMBOL_SET,
  SCRYFALL_SYMBOL_BASE,
  SYMBOL_ADVANCE_EM,
  SYMBOL_BOX_EM,
  SYMBOL_DIR,
  SYMBOL_DROP_EM,
  SYMBOL_MARGIN_EM,
  SYMBOL_SETS,
  SYMBOL_TOKENS,
  colorWord,
  oracleChunks,
  symbolArt,
  symbolAssetName,
  symbolLabel,
  symbolSetFrom,
} from '@mtg/render-spec';
export type { OracleChunk, OracleSymbolChunk, OracleTextChunk, SymbolArt, SymbolSet } from '@mtg/render-spec';

/**
 * The registry's art with a fresh browser cache key on staged SVGs, so the
 * print renderer's references stay unchanged. Named apart from the registry's
 * `symbolArt` because it is a different function, and two packages exporting
 * one name for two behaviors is what `package-surfaces.test.ts` refuses.
 */
export function browserSymbolArt(token: string, set: SymbolSet): SymbolArt | null {
  const art = symbolArt(token, set);
  return set === 'local' && art?.kind === 'image' ? { ...art, href: `${art.href}?v=2` } : art;
}
