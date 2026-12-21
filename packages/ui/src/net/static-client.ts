declare const __MTG_STATIC_CLIENT__: boolean | undefined;
declare const __MTG_STATIC_ASSETS__: readonly string[] | undefined;

let staticClientOverride: boolean | undefined;
let staticAssetsOverride: readonly string[] | undefined;

/**
 * Overrides compile-time static client flags inside unit tests so components and
 * data hooks can exercise offline behavior without a Vite client build.
 */
export function setStaticClientForTest(
  enabled: boolean | undefined,
  assets?: readonly string[] | undefined,
): void {
  staticClientOverride = enabled;
  staticAssetsOverride = assets;
}

/**
 * Returns `true` when running inside a self-contained static offline bundle
 * (such as `out/apple-client-web`) where no backend API or dev server exists.
 */
export function isStaticClient(): boolean {
  if (staticClientOverride !== undefined) return staticClientOverride;
  return typeof __MTG_STATIC_CLIENT__ === 'boolean' && __MTG_STATIC_CLIENT__;
}

/**
 * Returns `true` when `url` is present in the bundled static manifest (or when
 * not running in static client mode, where any local URL may be staged).
 */
export function hasStaticAsset(url: string): boolean {
  if (!isStaticClient()) return true;
  const manifest =
    staticAssetsOverride !== undefined
      ? staticAssetsOverride
      : typeof __MTG_STATIC_ASSETS__ === 'undefined'
        ? []
        : __MTG_STATIC_ASSETS__;
  return manifest.includes(url.replace(/^\.\//, ''));
}

/**
 * Guards optional data-file URLs in static client builds so missing unbundled
 * artifacts stay in their absent state instead of issuing 404 probes.
 */
export function staticAssetUrl(url: string | undefined): string | undefined {
  if (url === undefined) return undefined;
  return hasStaticAsset(url) ? url : undefined;
}
