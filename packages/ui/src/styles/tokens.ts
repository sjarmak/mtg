/**
 * The route palettes: the blocks a single route re-values for itself, and the
 * rules that put them on the page.
 *
 * The palette they re-value is `@mtg/render-spec`'s `tokens.ts`, and this file
 * re-exports it, so nothing in this package changed module path when the halves
 * split (`mtg-ey09`). The split line is a route: `UI_MODES` is the app's own
 * list of tabs, and a printed card file has no tabs, so everything below needs
 * `../app/router` and nothing above it may.
 */
import { UI_MODES } from '../app/router';
import { cssBlock, cssSelector } from '@mtg/render-spec';
import { LIGHT_TOKENS, MAT_LIGHT_TOKENS } from '@mtg/render-spec';
import type { UiMode, UiSub } from '../app/router';

export {
  BOARD_SURFACE_TOKEN,
  COLOR_IDENTITIES,
  DARK_TOKENS,
  IDENTITY_LABELS,
  LIGHT_TOKENS,
  MAT_DARK_TOKENS,
  MAT_LIGHT_TOKENS,
  MAT_TOKEN_CSS,
  SCALE_TOKENS,
  TOKEN_CSS,
} from '@mtg/render-spec';
export type { ColorIdentity } from '@mtg/render-spec';

/**
 * The attribute the shell stamps with the route it is showing. Written once
 * here and read by `app/Shell.ts`, so the markup and the selector cannot end up
 * naming two different things.
 */
export const ROUTE_SCOPE_ATTRIBUTE = 'data-mtg-mode';

/** The selector matching the shell while it is showing `mode`. */
export function routeScope(mode: UiMode): string {
  return `[${ROUTE_SCOPE_ATTRIBUTE}='${mode}']`;
}

/**
 * The second attribute the shell stamps: which section of the mode it is
 * showing. A sheet that is about one section — the replay viewer's column, the
 * deck editor's phone rows — keys on the pair rather than on the mode, since
 * `mtg-a982g.1` made those sections of a destination rather than tabs.
 */
export const SUB_SCOPE_ATTRIBUTE = 'data-mtg-sub';

/** The selector matching the shell while it is showing `sub`, in any mode. */
export function subScope(sub: UiSub): string {
  return `[${SUB_SCOPE_ATTRIBUTE}='${sub}']`;
}

/**
 * The selector matching the shell while it is showing exactly `sub` of `mode`.
 *
 * The section half is wrapped in `:where()`, which contributes nothing to
 * specificity, so this selector weighs exactly what a bare `routeScope` does:
 * one attribute. That is load-bearing for `./board/geometry.ts`, whose `:is()`
 * list of fitted-board scopes takes the weight of its widest argument. When the
 * replay scope was the plain pair, every rule under that list gained an
 * attribute over the unscoped overrides written to tie with it, and a tapped
 * slot on the played table kept the printed trim instead of its square.
 */
export function viewScope(mode: UiMode, sub: UiSub): string {
  return `${routeScope(mode)}:where(${subScope(sub)})`;
}

/** A palette narrower than the document: the same token names, re-valued. */
export interface ScopedPalette {
  readonly light: string;
  readonly dark: string;
}

/**
 * The same three-way theme resolution `TOKEN_CSS` performs, under a selector
 * rather than at the document root: the bare selector carries light, and the
 * two dark blocks nest the root-level guards ahead of it so a viewer who pinned
 * light still gets light inside the scope.
 *
 * A scope's light block does not compete with `:root` at all, and the earlier
 * explanation that it ties on specificity and wins on order was wrong
 * (`mtg-bc2.108`, disproved in a real CSS engine rather than argued). `:root`
 * matches `html` and the scope matches the shell `div`, so the two are
 * declarations on different elements: the div's own value beats the value it
 * would otherwise inherit, at any source order, and a JSDOM probe reads the
 * scope's value identically with the sheet ordered either way.
 *
 * `uiStyleSheet()` still appends these after `TOKEN_CSS`, and `viewportScheme`
 * below is the reason. That rule lands on the root element, where it really
 * does tie with `TOKEN_CSS`'s own root guards and really does win on order
 * alone.
 */
export function scopedPalette(rawSelector: string, rawLight: string, rawDark: string): string {
  // Guarded rather than trusted (`mtg-bc2.109`): all three arguments land in
  // live CSS, and a `}` in any of them closes the rule early. The registry
  // below is literals in this file, which makes the hole latent; latent is a
  // fact about today's callers rather than about this function.
  const selector = cssSelector(rawSelector);
  const light = cssBlock(rawLight);
  const dark = cssBlock(rawDark);
  return `${selector} {${light}}

@media (prefers-color-scheme: dark) {
  :root:not([data-theme='light']) ${selector} {${dark}}
}

:root[data-theme='dark'] ${selector} {${dark}}
`;
}

/**
 * The route palette: paper, for every viewer, in every theme.
 *
 * The whole light palette rather than a chosen subset of it, and that is the
 * decision rather than laziness. The mat holds cards, and a card's frame, its
 * pips, its seal and its ground come from the identity tokens, the surfaces and
 * the ink; the moves under it are buttons, which reach for the accent and its
 * hover and its disabled ground; a permanent's marks reach for positive,
 * negative and pending. Pinning the table to paper and leaving the cards on it
 * dark is not half a fix, it is a worse surface than either theme on its own, so
 * the route's palette travels as one thing.
 *
 * Written as the two light blocks themselves rather than as a copy of their
 * values: a copy is a second palette to keep level with the first by hand, and
 * a card whose identity the copy had never heard of would resolve to whatever
 * the document said, which on this route is the bug being fixed. The seven
 * `--mtg-frame-<identity>` fills ride along unused — `@mtg/card-render` is their
 * only consumer — because carrying the block whole is what makes the drift
 * impossible.
 *
 * Both blocks are the same text, which `scopedPalette` emits three times: the
 * bare selector, the dark-preference guard, and the pinned-dark guard. That is
 * the point. `packages/ui/test/tokens.test.ts` holds a scope to declaring the
 * same *names* in light and dark, not to declaring different values, and a route
 * that must not follow the viewer's theme is exactly the case where the same
 * values in both is the correct answer.
 */
const PAPER_PALETTE = `${LIGHT_TOKENS}${MAT_LIGHT_TOKENS}`;

/**
 * Replaces declared CSS properties in a palette block in place, keeping every
 * untouched token (including every printed-card frame, pip, rarity, sheen, and
 * pregame d20 token) inherited verbatim from `@mtg/render-spec`.
 */
function overridePalette(base: string, overrides: Readonly<Record<string, string>>): string {
  let out = base;
  for (const [property, value] of Object.entries(overrides)) {
    const pattern = new RegExp(`((?:^|;)\\s*${property}\\s*:\\s*)[^;]*;`);
    if (!pattern.test(out)) {
      throw new Error(`cannot override undeclared palette property: ${property}`);
    }
    out = out.replace(pattern, `$1${value};`);
  }
  return out;
}

/** Reads a single declared value from a palette block so card faces never copy literals. */
function tokenValueFrom(block: string, property: string): string {
  const found = new RegExp(`(?:^|;)\\s*${property}\\s*:\\s*([^;]*);`).exec(block);
  if (found === null) throw new Error(`${property} is not declared in palette block`);
  return (found[1] ?? '').trim();
}

const PLAY_GUNMETAL_IVORY_OVERRIDES: Readonly<Record<string, string>> = {
  'color-scheme': 'dark',
  '--mtg-surface-page': 'oklch(0.162 0.015 50)',
  '--mtg-surface-raised': 'oklch(0.244 0.019 52)',
  '--mtg-surface-sunken': 'oklch(0.132 0.013 48)',
  '--mtg-surface-rail': 'oklch(0.194 0.017 50)',
  '--mtg-surface-inset': 'oklch(0.292 0.022 54)',
  '--mtg-ink': 'oklch(0.942 0.014 82)',
  '--mtg-ink-muted': 'oklch(0.778 0.020 74)',
  '--mtg-ink-faint': 'oklch(0.688 0.018 70)',
  '--mtg-ink-inverse': 'oklch(0.162 0.018 48)',
  '--mtg-line': 'oklch(0.328 0.024 58)',
  '--mtg-line-strong': 'oklch(0.460 0.036 64)',
  '--mtg-accent': 'oklch(0.848 0.072 78)',
  '--mtg-accent-hover': 'oklch(0.896 0.064 80)',
  '--mtg-accent-soft': 'oklch(0.286 0.034 62)',
  '--mtg-accent-ink': 'oklch(0.162 0.018 48)',
  '--mtg-positive': 'oklch(0.735 0.082 150)',
  '--mtg-negative': 'oklch(0.655 0.095 26)',
  '--mtg-pending': 'oklch(0.815 0.068 78)',
  '--mtg-status-negative': 'oklch(0.282 0.048 26)',
  '--mtg-status-negative-ink': 'oklch(0.930 0.022 34)',
  '--mtg-status-pending': 'oklch(0.280 0.030 74)',
  '--mtg-status-pending-ink': 'oklch(0.924 0.024 82)',
  '--mtg-ready': 'oklch(0.858 0.070 78)',
  '--mtg-ready-soft': 'oklch(0.858 0.070 78 / 0.24)',
  '--mtg-ready-lift': 'brightness(1.04)',
  '--mtg-shadow-card': '0 2px 6px oklch(0.06 0.012 45 / 0.62), 0 8px 20px oklch(0.06 0.012 45 / 0.44)',
  '--mtg-shadow-raised': '0 1px 2px oklch(0.06 0.012 45 / 0.54), inset 0 1px 0 oklch(0.88 0.045 78 / 0.10)',
  '--mtg-scroll-edge': 'oklch(0.06 0.012 45 / 0.54)',
  '--mtg-mat': 'oklch(0.208 0.019 52)',
  '--mtg-mat-weave': 'oklch(0.164 0.015 48)',
  '--mtg-mat-well': 'oklch(0.184 0.017 50)',
  '--mtg-mat-edge': 'oklch(0.340 0.028 60)',
  '--mtg-mat-seam': 'oklch(0.420 0.048 34)',
  '--mtg-mat-band-far': 'oklch(0.278 0.020 52)',
  '--mtg-mat-band-far-lit': 'oklch(0.298 0.022 54)',
  '--mtg-mat-band-far-edge': 'oklch(0.415 0.032 60)',
  '--mtg-mat-band-far-ink': 'oklch(0.850 0.016 78)',
  '--mtg-mat-band-near': 'oklch(0.168 0.015 48)',
  '--mtg-mat-band-near-lit': 'oklch(0.194 0.018 50)',
  '--mtg-mat-band-near-edge': 'oklch(0.355 0.028 60)',
  '--mtg-mat-band-near-ink': 'oklch(0.810 0.016 76)',
  '--mtg-shadow-table':
    '0 2px 6px oklch(0.06 0.012 45 / 0.54), 0 14px 32px oklch(0.06 0.012 45 / 0.48), inset 0 1px 0 oklch(0.76 0.040 72 / 0.20)',
};

export const PLAY_GUNMETAL_IVORY_PALETTE = overridePalette(PAPER_PALETTE, PLAY_GUNMETAL_IVORY_OVERRIDES);
export const PLAY_DEEP_SLATE_PALETTE = PLAY_GUNMETAL_IVORY_PALETTE;

/**
 * Tokens that `.mtg-card` reads for its printed interior ink, pending art box,
 * and card hairlines. Pinned back to `LIGHT_TOKENS` on the dark Deep Slate play
 * surface so printed cards stay crisp dark serif text on light colored frames.
 */
const PRINTED_CARD_CHROME_TOKENS = [
  '--mtg-ink',
  '--mtg-ink-muted',
  '--mtg-ink-faint',
  '--mtg-ink-inverse',
  '--mtg-surface-raised',
  '--mtg-surface-sunken',
  '--mtg-surface-inset',
  '--mtg-line',
  '--mtg-hatch',
  '--mtg-pending',
] as const;

const PRINTED_CARD_FACE_CSS = `${UI_MODES.map((mode) => `${routeScope(mode)} :is(.mtg-card, .mtg-deck-card, .mtg-strips__card)`).join(',\n')} {
  color: var(--mtg-ink);
${PRINTED_CARD_CHROME_TOKENS.map((token) => `  ${token}: ${tokenValueFrom(LIGHT_TOKENS, token)};`).join('\n')}
}
`;

/**
 * Routes that re-value tokens for themselves: all of them.
 *
 * All modes use the approved Deep Slate chrome. Printed card surfaces retain
 * paper ink and panels independently of their surrounding application mode.
 * Both theme halves stay pinned so OS preference never changes that contract.
 */
export const SCOPED_PALETTES: ReadonlyMap<UiMode, ScopedPalette> = new Map(
  UI_MODES.map((mode) => [mode, { light: PLAY_DEEP_SLATE_PALETTE, dark: PLAY_DEEP_SLATE_PALETTE }]),
);

/**
 * The declarations in a palette block that are not custom properties.
 *
 * A palette is nearly all `--mtg-*` names, and those reach everything under the
 * block that declares them by inheriting, which is the whole of what a scope on
 * `.mtg-shell` has to do. `color-scheme` is the exception in both directions: it
 * is not a custom property, and the thing that reads it is not an element the
 * scope contains. It tells the browser which way round to draw the chrome the
 * sheet never touches — the scrollbar, the ground under a `<select>`, a date
 * field's own controls — and the *viewport's* scrollbar is drawn from the value
 * on the root element, one level above every scope.
 *
 * Lifted out of the palette rather than named here, so a route that stopped
 * being paper would take the chrome with it. Nothing filters to nothing, which
 * is the case a palette narrowed past this declaration would produce, and
 * `test/tokens.test.ts` fails a registered scope that hands the viewport an
 * empty rule.
 */
export function nativeDeclarations(block: string): string {
  return (
    block
      // A comment is not a declaration, and one holding a colon reads as one to
      // the filter below. A palette says why its values are what they are, so
      // this is a thing palettes contain rather than a hypothetical.
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .split(';')
      .map((declaration) => declaration.trim())
      .filter((declaration) => declaration.includes(':') && !declaration.startsWith('--'))
      .map((declaration) => `\n  ${declaration};`)
      .join('')
  );
}

/**
 * What a route hands the root element, under the same three-way resolution the
 * palettes get.
 *
 * `:has()` is the whole mechanism: a scope is registered on the shell, and this
 * is the one direction CSS lets a rule read the other way, so the root can ask
 * which route is on the page. Every guard is the root-level guard with the
 * question appended, so the scope's light block and its dark block land where
 * the scope's own palette lands and a viewer who pinned light still gets light.
 *
 * `:root:has(SCOPE)` ties with `TOKEN_CSS`'s `:root:not([data-theme='light'])`
 * on specificity, so it wins on order alone, the same way a scope's light block
 * wins over `:root`. `uiStyleSheet()` appending this after `TOKEN_CSS` is what
 * makes that true.
 */
export function viewportScheme(rawSelector: string, rawLight: string, rawDark: string): string {
  const selector = cssSelector(rawSelector);
  const light = cssBlock(rawLight);
  const dark = cssBlock(rawDark);
  return `:root:has(${selector}) {${light}}

@media (prefers-color-scheme: dark) {
  :root:not([data-theme='light']):has(${selector}) {${dark}}
}

:root[data-theme='dark']:has(${selector}) {${dark}}
`;
}

/**
 * Every registered scope, in one block, for `uiStyleSheet()` to append: the
 * palette on the shell, and the chrome the shell cannot reach on the root.
 */
export const SCOPED_TOKEN_CSS: string =
  [...SCOPED_PALETTES]
    .map(
      ([mode, palette]) =>
        `${scopedPalette(routeScope(mode), palette.light, palette.dark)}${viewportScheme(
          routeScope(mode),
          nativeDeclarations(palette.light),
          nativeDeclarations(palette.dark),
        )}`,
    )
    .join('\n') + `\n${PRINTED_CARD_FACE_CSS}`;
