/**
 * Runtime CSS Color 4/5 fallback for older embedded WebViews (e.g. Android
 * System WebView 109 on Retroid Pocket 6, before Chromium 111 added `oklch()`,
 * `oklab()`, and `color-mix()`). Modern WebViews and JS test environments
 * without `CSS.supports` leave the original stylesheet untouched.
 */

type Rgba = readonly [number, number, number, number];

const CARD_PAPER_FALLBACK: Rgba = [242, 234, 220, 1];
const INSET_FALLBACK: Rgba = [58, 52, 46, 1];
const CURRENT_COLOR_FALLBACK: Rgba = [239, 231, 218, 1];

interface CssGlobal {
  readonly CSS?: { readonly supports?: (property: string, value: string) => boolean };
}

export function needsColorDownlevel(): boolean {
  const css = (globalThis as CssGlobal).CSS;
  return (
    typeof css?.supports === 'function' &&
    (!css.supports('color', 'oklch(0.5 0.1 50)') ||
      !css.supports('color', 'color-mix(in oklab, white 50%, black)'))
  );
}

function clampByte(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(255, Math.round(v)));
}

function gammaEncode(lin: number): number {
  const c = lin <= 0.0031308 ? 12.92 * lin : 1.055 * Math.pow(Math.max(0, lin), 1 / 2.4) - 0.055;
  return clampByte(c * 255);
}

function formatRgba([r, g, b, a]: Rgba): string {
  const rc = clampByte(r);
  const gc = clampByte(g);
  const bc = clampByte(b);
  const ac = Math.max(0, Math.min(1, a));
  if (ac >= 0.9995) return `rgb(${rc}, ${gc}, ${bc})`;
  return `rgba(${rc}, ${gc}, ${bc}, ${Number(ac.toFixed(3))})`;
}

function oklabToRgba(L: number, a: number, b: number, alpha: number): Rgba {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;
  const rLin = +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const gLin = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const bLin = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;
  return [gammaEncode(rLin), gammaEncode(gLin), gammaEncode(bLin), alpha];
}

function parseUnitValue(token: string, percentScale = 1): number {
  const trimmed = token.trim();
  if (trimmed.endsWith('%')) {
    return (Number.parseFloat(trimmed.slice(0, -1)) / 100) * percentScale;
  }
  return Number.parseFloat(trimmed);
}

function parseAngleDeg(token: string): number {
  const trimmed = token.trim().toLowerCase();
  if (trimmed === 'none') return 0;
  if (trimmed.endsWith('deg')) return Number.parseFloat(trimmed.slice(0, -3));
  if (trimmed.endsWith('rad')) return (Number.parseFloat(trimmed.slice(0, -3)) * 180) / Math.PI;
  if (trimmed.endsWith('turn')) return Number.parseFloat(trimmed.slice(0, -4)) * 360;
  if (trimmed.endsWith('grad')) return (Number.parseFloat(trimmed.slice(0, -4)) * 360) / 400;
  return Number.parseFloat(trimmed);
}

function parseAlpha(token: string | undefined): number {
  if (token === undefined) return 1;
  const trimmed = token.trim();
  if (trimmed.endsWith('%')) return Math.max(0, Math.min(1, Number.parseFloat(trimmed.slice(0, -1)) / 100));
  return Math.max(0, Math.min(1, Number.parseFloat(trimmed)));
}

function convertOklchOrOklab(css: string): string {
  return css.replace(/\b(oklch|oklab)\(([^)]+)\)/gi, (full, kind: string, body: string) => {
    const [coordsPart, alphaPart] = body.split('/');
    const parts = (coordsPart ?? '').trim().split(/\s+/).filter(Boolean);
    if (parts.length < 3) return full;
    const L = parseUnitValue(parts[0]!);
    const alpha = parseAlpha(alphaPart);
    if (kind.toLowerCase() === 'oklch') {
      const C = parseUnitValue(parts[1]!, 0.4);
      const H = parseAngleDeg(parts[2]!);
      const rad = (H * Math.PI) / 180;
      return formatRgba(oklabToRgba(L, C * Math.cos(rad), C * Math.sin(rad), alpha));
    }
    const a = parseUnitValue(parts[1]!, 0.4);
    const b = parseUnitValue(parts[2]!, 0.4);
    return formatRgba(oklabToRgba(L, a, b, alpha));
  });
}

function splitTopLevelArgs(inner: string, sep: string): string[] {
  const args: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i]!;
    if (ch === '(') depth += 1;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    else if (depth === 0 && ch === sep) {
      args.push(inner.slice(start, i).trim());
      start = i + 1;
    }
  }
  args.push(inner.slice(start).trim());
  return args;
}

function parseHexColor(hex: string): Rgba | null {
  const h = hex.slice(1);
  if (h.length === 3) {
    return [
      Number.parseInt(h[0]! + h[0]!, 16),
      Number.parseInt(h[1]! + h[1]!, 16),
      Number.parseInt(h[2]! + h[2]!, 16),
      1,
    ];
  }
  if (h.length === 6) {
    return [
      Number.parseInt(h.slice(0, 2), 16),
      Number.parseInt(h.slice(2, 4), 16),
      Number.parseInt(h.slice(4, 6), 16),
      1,
    ];
  }
  if (h.length === 8) {
    return [
      Number.parseInt(h.slice(0, 2), 16),
      Number.parseInt(h.slice(2, 4), 16),
      Number.parseInt(h.slice(4, 6), 16),
      Number.parseInt(h.slice(6, 8), 16) / 255,
    ];
  }
  return null;
}

function parseCssColor(
  rawExpr: string,
  localVars: ReadonlyMap<string, string>,
  globalVars: ReadonlyMap<string, string>,
  depth = 0,
): Rgba {
  if (depth > 8) return [128, 128, 128, 1];
  const expr = rawExpr.trim();
  const lower = expr.toLowerCase();
  if (lower === 'transparent') return [0, 0, 0, 0];
  if (lower === 'white') return [255, 255, 255, 1];
  if (lower === 'black') return [0, 0, 0, 1];
  if (lower === 'currentcolor') return CURRENT_COLOR_FALLBACK;
  if (expr.startsWith('#')) return parseHexColor(expr) ?? [128, 128, 128, 1];

  const rgbMatch = /^rgba?\((.+)\)$/i.exec(expr);
  if (rgbMatch !== null) {
    const inner = rgbMatch[1]!.trim();
    if (inner.includes(',')) {
      const nums = inner.split(',').map((s) => Number.parseFloat(s.trim()));
      return [nums[0] ?? 0, nums[1] ?? 0, nums[2] ?? 0, nums[3] ?? 1];
    }
    const [rgbPart, alphaPart] = inner.split('/');
    const nums = (rgbPart ?? '')
      .trim()
      .split(/\s+/)
      .map((s) => Number.parseFloat(s));
    return [nums[0] ?? 0, nums[1] ?? 0, nums[2] ?? 0, parseAlpha(alphaPart)];
  }

  if (lower.startsWith('var(') && expr.endsWith(')')) {
    const inner = expr.slice(4, -1).trim();
    const parts = splitTopLevelArgs(inner, ',');
    const name = (parts[0] ?? '').trim();
    const fallback = parts.length > 1 ? parts.slice(1).join(',').trim() : undefined;
    const resolved = localVars.get(name) ?? globalVars.get(name);
    if (resolved !== undefined) {
      if (resolved.toLowerCase().includes('color-mix(')) {
        return parseCssColor(
          resolveColorMixInText(resolved, localVars, globalVars, depth + 1),
          localVars,
          globalVars,
          depth + 1,
        );
      }
      return parseCssColor(resolved, localVars, globalVars, depth + 1);
    }
    if (fallback !== undefined) return parseCssColor(fallback, localVars, globalVars, depth + 1);
    if (name === '--identity') return INSET_FALLBACK;
    if (name === '--panel' || name.startsWith('--pair-title')) return CARD_PAPER_FALLBACK;
  }

  return INSET_FALLBACK;
}

function parseColorMixStop(
  arg: string,
  localVars: ReadonlyMap<string, string>,
  globalVars: ReadonlyMap<string, string>,
  depth: number,
): { color: Rgba; pct?: number } {
  const parts = splitTopLevelArgs(arg, ' ').filter(Boolean);
  let pct: number | undefined;
  let colorTokens = parts;
  if (parts.length >= 2 && parts[parts.length - 1]!.endsWith('%')) {
    pct = Number.parseFloat(parts[parts.length - 1]!.slice(0, -1));
    colorTokens = parts.slice(0, -1);
  } else if (parts.length >= 2 && parts[0]!.endsWith('%')) {
    pct = Number.parseFloat(parts[0]!.slice(0, -1));
    colorTokens = parts.slice(1);
  }
  const color = parseCssColor(colorTokens.join(' '), localVars, globalVars, depth + 1);
  return pct === undefined ? { color } : { color, pct };
}

function evaluateColorMix(
  body: string,
  localVars: ReadonlyMap<string, string>,
  globalVars: ReadonlyMap<string, string>,
  depth: number,
): string {
  const args = splitTopLevelArgs(body, ',');
  if (args.length !== 3) return formatRgba(INSET_FALLBACK);
  const stop1 = parseColorMixStop(args[1]!, localVars, globalVars, depth);
  const stop2 = parseColorMixStop(args[2]!, localVars, globalVars, depth);

  let p1 = stop1.pct;
  let p2 = stop2.pct;
  if (p1 === undefined && p2 === undefined) {
    p1 = 50;
    p2 = 50;
  } else if (p1 === undefined && p2 !== undefined) {
    p1 = 100 - p2;
  } else if (p2 === undefined && p1 !== undefined) {
    p2 = 100 - p1;
  }
  const sum = (p1 ?? 50) + (p2 ?? 50);
  if (sum <= 0) return 'transparent';
  const alphaMultiplier = sum < 100 ? sum / 100 : 1;
  const w1 = (p1 ?? 50) / sum;
  const w2 = (p2 ?? 50) / sum;

  const [r1, g1, b1, a1] = stop1.color;
  const [r2, g2, b2, a2] = stop2.color;
  const outAlpha = (a1 * w1 + a2 * w2) * alphaMultiplier;
  if (outAlpha <= 0.0005) return 'transparent';
  const unpremult = a1 * w1 + a2 * w2 || 1;
  const r = (r1 * a1 * w1 + r2 * a2 * w2) / unpremult;
  const g = (g1 * a1 * w1 + g2 * a2 * w2) / unpremult;
  const b = (b1 * a1 * w1 + b2 * a2 * w2) / unpremult;
  return formatRgba([r, g, b, outAlpha]);
}

function resolveColorMixInText(
  text: string,
  localVars: ReadonlyMap<string, string>,
  globalVars: ReadonlyMap<string, string>,
  depth = 0,
): string {
  if (depth > 8) return text;
  let out = '';
  let idx = 0;
  const needle = 'color-mix(';
  while (idx < text.length) {
    const start = text.toLowerCase().indexOf(needle, idx);
    if (start < 0) {
      out += text.slice(idx);
      break;
    }
    out += text.slice(idx, start);
    let parenDepth = 1;
    let cursor = start + needle.length;
    while (cursor < text.length && parenDepth > 0) {
      const ch = text[cursor]!;
      if (ch === '(') parenDepth += 1;
      else if (ch === ')') parenDepth -= 1;
      cursor += 1;
    }
    if (parenDepth !== 0) {
      out += text.slice(start);
      break;
    }
    const inner = text.slice(start + needle.length, cursor - 1);
    const resolvedInner = resolveColorMixInText(inner, localVars, globalVars, depth + 1);
    out += evaluateColorMix(resolvedInner, localVars, globalVars, depth);
    idx = cursor;
  }
  return out;
}

const CARD_SURFACE_SCOPE_RE = /\.mtg-card\b|\.mtg-deck-card\b|\.mtg-strips__card\b/;
const GRADIENT_COLOR_SPACES = '(?:oklab|oklch|srgb(?:-linear)?|lab|lch|hsl|hwb|xyz(?:-d50|-d65)?)';
const GRADIENT_LEADING_SPACE_RE = new RegExp(
  `(\\b(?:repeating-)?(?:linear|radial|conic)-gradient\\(\\s*)in\\s+${GRADIENT_COLOR_SPACES}(?:\\s+(?:shorter|longer|increasing|decreasing)\\s+hue)?\\s*,\\s*`,
  'gi',
);
const GRADIENT_TRAILING_SPACE_RE = new RegExp(
  `(\\b(?:repeating-)?(?:linear|radial|conic)-gradient\\(\\s*[^,()]+?)\\s+in\\s+${GRADIENT_COLOR_SPACES}(?:\\s+(?:shorter|longer|increasing|decreasing)\\s+hue)?(?=\\s*,)`,
  'gi',
);
const DECK_IDENTITY_CODES = ['w', 'u', 'b', 'r', 'g', 'm', 'c', 'l'] as const;

function stripGradientColorSpaces(css: string): string {
  return css.replace(GRADIENT_LEADING_SPACE_RE, '$1').replace(GRADIENT_TRAILING_SPACE_RE, '$1');
}

function collectGlobalVars(css: string): Map<string, string> {
  const vars = new Map<string, string>();
  const blockRe = /([^{}]+)\{([^{}]+)\}/g;
  const varRe = /(--[\w-]+)\s*:\s*([^;{}]+);/g;
  for (const blockMatch of css.matchAll(blockRe)) {
    const selector = blockMatch[1] ?? '';
    // Card-paper scopes rebind surface tokens to bright paper locally and must not overwrite Taproom dark shell tokens.
    if (CARD_SURFACE_SCOPE_RE.test(selector)) continue;
    const body = blockMatch[2] ?? '';
    for (const match of body.matchAll(varRe)) {
      const name = match[1]!;
      const value = match[2]!.trim();
      if (value.includes('rgb(') || value.includes('rgba(') || value.startsWith('#')) {
        vars.set(name, value);
      }
    }
  }
  return vars;
}

function appendIdentityDeckTintRules(css: string, globalVars: ReadonlyMap<string, string>): string {
  if (!css.includes('.mtg-deckcard') || !globalVars.has('--mtg-surface-raised')) {
    return css;
  }
  const emptyLocal = new Map<string, string>();
  const rules: string[] = [];
  for (const id of DECK_IDENTITY_CODES) {
    if (!globalVars.has(`--mtg-color-${id}`)) continue;
    const tint = evaluateColorMix(
      `in oklab, var(--mtg-color-${id}) 18%, var(--mtg-surface-raised)`,
      emptyLocal,
      globalVars,
      0,
    );
    rules.push(
      `.mtg-precon-picker .mtg-deckcard[data-identity='${id}']:not([data-unavailable='true'])::before,
.mtg-decklib__sets .mtg-deckcard[data-kind='precon'][data-identity='${id}']:not([data-unavailable='true'])::before {
  background: linear-gradient(160deg, ${tint} 0%, var(--mtg-surface-raised) 58%, var(--mtg-surface-sunken) 100%);
}`,
    );
  }
  if (rules.length === 0) return css;
  return `${css}\n@media (pointer: coarse) {\n${rules.join('\n')}\n}\n`;
}

function extractBlockVars(css: string, pos: number): Map<string, string> {
  const vars = new Map<string, string>();
  const open = css.lastIndexOf('{', pos);
  if (open < 0) return vars;
  const close = css.indexOf('}', open);
  const block = close < 0 ? css.slice(open + 1) : css.slice(open + 1, close);
  const re = /(--[\w-]+)\s*:\s*([^;{}]+);/g;
  for (const match of block.matchAll(re)) {
    vars.set(match[1]!, match[2]!.trim());
  }
  return vars;
}

/**
 * Converts `oklch(...)`, `oklab(...)`, `color-mix(...)`, and CSS Color 4
 * gradient interpolation spaces into CSS Color 3 values so WebViews older than
 * Chromium 111 retain the full Taproom dark palette, deck trims, and card tints.
 */
export function downlevelModernColors(css: string): string {
  const convertedOklch = stripGradientColorSpaces(convertOklchOrOklab(css));
  const globalVars = collectGlobalVars(convertedOklch);
  const emptyLocal = new Map<string, string>();

  let out = '';
  let idx = 0;
  const needle = 'color-mix(';
  while (idx < convertedOklch.length) {
    const start = convertedOklch.toLowerCase().indexOf(needle, idx);
    if (start < 0) {
      out += convertedOklch.slice(idx);
      break;
    }
    out += convertedOklch.slice(idx, start);
    let depth = 1;
    let cursor = start + needle.length;
    while (cursor < convertedOklch.length && depth > 0) {
      const ch = convertedOklch[cursor]!;
      if (ch === '(') depth += 1;
      else if (ch === ')') depth -= 1;
      cursor += 1;
    }
    if (depth !== 0) {
      out += convertedOklch.slice(start);
      break;
    }
    const localVars = extractBlockVars(convertedOklch, start);
    const body = resolveColorMixInText(
      convertedOklch.slice(start + needle.length, cursor - 1),
      localVars.size > 0 ? localVars : emptyLocal,
      globalVars,
    );
    out += evaluateColorMix(body, localVars.size > 0 ? localVars : emptyLocal, globalVars, 0);
    idx = cursor;
  }
  return appendIdentityDeckTintRules(stripGradientColorSpaces(out), globalVars);
}
