import { describe, expect, it, vi } from 'vitest';
import { ANALYSIS_CSS } from '../../src/routes/analysis/styles';
import { uiStyleSheet } from '../../src/styles';
import { downlevelModernColors, needsColorDownlevel } from '../../src/styles/color-compat';

describe('color-compat downleveling for older WebViews (Chromium < 111)', () => {
  it('converts oklch, oklab, and color-mix calls in uiStyleSheet and ANALYSIS_CSS without leaving any unresolved modern calls', () => {
    const downUi = downlevelModernColors(uiStyleSheet());
    expect(downUi).not.toMatch(/\boklch\(/i);
    expect(downUi).not.toMatch(/\boklab\(/i);
    expect(downUi).not.toMatch(/\bcolor-mix\(/i);
    expect(downUi).not.toMatch(
      /\b(?:linear|radial|conic)-gradient\([^)]*\bin\s+(?:oklab|oklch|srgb|lab|lch|hsl|hwb|xyz)\b/i,
    );
    expect(downUi).toContain('--color-trim: linear-gradient(90deg, var(--mtg-color-r), var(--mtg-color-g));');
    expect(downUi).toContain('--mtg-surface-page: rgb(');
    expect(downUi).toContain('--mtg-surface-raised: rgb(');

    const tileMatch =
      /\.mtg-precon-picker \.mtg-deckcard::before\s*\{[^}]*linear-gradient\(\s*160deg,\s*rgb\((\d+),\s*(\d+),\s*(\d+)\)/.exec(
        downUi,
      );
    expect(tileMatch).not.toBeNull();
    expect(Number(tileMatch![1])).toBeLessThan(80);
    expect(Number(tileMatch![2])).toBeLessThan(80);
    expect(Number(tileMatch![3])).toBeLessThan(80);

    const identityRuleMatch =
      /\.mtg-precon-picker \.mtg-deckcard\[data-identity='m'\]:not\(\[data-unavailable='true'\]\)::before[^{]*\{\s*background:\s*linear-gradient\(160deg,\s*rgb\((\d+),\s*(\d+),\s*(\d+)\)/.exec(
        downUi,
      );
    expect(identityRuleMatch).not.toBeNull();
    expect(Number(identityRuleMatch![1])).toBeGreaterThan(Number(tileMatch![1]));
    expect(Number(identityRuleMatch![1])).toBeLessThan(120);

    expect(downUi).toMatch(/\.mtg-card\s*\{[^}]*align-items:\s*stretch;/);
    expect(downUi).toMatch(/\.mtg-deckcard\s*\{[^}]*align-items:\s*stretch;/);

    const downAnalysis = downlevelModernColors(ANALYSIS_CSS);
    expect(downAnalysis).not.toMatch(/\boklch\(/i);
    expect(downAnalysis).not.toMatch(/\boklab\(/i);
    expect(downAnalysis).not.toMatch(/\bcolor-mix\(/i);
  });

  it('converts opaque and translucent oklch values cleanly to sRGB', () => {
    const opaque = downlevelModernColors('background: oklch(0.162 0.015 50);');
    expect(opaque).toMatch(/^background: rgb\(\d+, \d+, \d+\);$/);

    const translucent = downlevelModernColors('box-shadow: 0 2px 6px oklch(0.06 0.012 45 / 0.62);');
    expect(translucent).toMatch(/^box-shadow: 0 2px 6px rgba\(\d+, \d+, \d+, 0\.62\);$/);
  });

  it('resolves color-mix with local rule variables, global tokens, and transparent', () => {
    const sample = `
      :root { --mtg-card-paper: rgb(242, 234, 220); --mtg-ready: rgb(210, 175, 110); }
      .card-r { --panel: rgb(235, 180, 165); --rules-paper: color-mix(in oklab, var(--panel), var(--mtg-card-paper)); }
      .glow { background: color-mix(in oklch, var(--mtg-ready) 20%, transparent); }
    `;
    const result = downlevelModernColors(sample);
    expect(result).toContain('--rules-paper: rgb(239, 207, 193);');
    expect(result).toContain('background: rgba(210, 175, 110, 0.2);');
  });

  it('detects downlevel need only when CSS.supports exists and rejects modern colors', () => {
    expect(needsColorDownlevel()).toBe(false);

    vi.stubGlobal('CSS', { supports: () => false });
    expect(needsColorDownlevel()).toBe(true);

    vi.stubGlobal('CSS', { supports: () => true });
    expect(needsColorDownlevel()).toBe(false);

    vi.unstubAllGlobals();
  });
});
