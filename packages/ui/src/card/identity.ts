import { COLORS } from '@mtg/dsl';

/** Moved to `@mtg/render-spec` by `mtg-ey09`; re-exported so paths here are unchanged. */
export { cardColorIdentity, cardColors, colorToIdentity, colorsToIdentity } from '@mtg/render-spec';

/** Use the displayed pips for a two-color web frame, or WUBRG if they do not specify an order. */
export function framePair(colors: string, manaCost: string | null): string | undefined {
  const pair = COLORS.filter((color) => colors.toUpperCase().includes(color));
  if (pair.length !== 2) return undefined;

  const cost = manaCost ?? '';
  if (!/\{[WUBRGC2]\/[WUBRG](?:\/P)?\}/.test(cost)) {
    const ordered = new Set(Array.from(cost.matchAll(/\{([WUBRG])(?:\/P)?\}/g), (pip) => pip[1]));
    if (ordered.size === 2 && pair.every((color) => ordered.has(color))) {
      return [...ordered].join('').toLowerCase();
    }
  }
  return pair.join('').toLowerCase();
}
