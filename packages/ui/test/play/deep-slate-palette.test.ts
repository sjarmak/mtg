import { describe, expect, it } from 'vitest';
import { MAT_CSS } from '../../src/styles/board/mat';
import { PLAY_DEEP_SLATE_PALETTE, PLAY_GUNMETAL_IVORY_PALETTE } from '../../src/styles/tokens';
import { contrastRatio, tokenColor } from '../support/oklch';

describe('Gunmetal & Ivory play-surface palette and mat', () => {
  it('draws a smooth matte radial vignette instead of a repeating crosshatch', () => {
    expect(MAT_CSS).not.toContain('repeating-linear-gradient');
    expect(MAT_CSS).toContain('radial-gradient(');
    expect(MAT_CSS).toContain('var(--mtg-mat-weave)');
  });

  it('uses warm tavern walnut chrome with burnished gold CTAs and muted terracotta danger tones', () => {
    expect(PLAY_DEEP_SLATE_PALETTE).toBe(PLAY_GUNMETAL_IVORY_PALETTE);
    const [, pageChroma, pageHue] = tokenColor(PLAY_GUNMETAL_IVORY_PALETTE, '--mtg-surface-page');
    const [, accentChroma, accentHue] = tokenColor(PLAY_GUNMETAL_IVORY_PALETTE, '--mtg-accent');
    const [, accentHoverChroma, accentHoverHue] = tokenColor(
      PLAY_GUNMETAL_IVORY_PALETTE,
      '--mtg-accent-hover',
    );
    const [, readyChroma] = tokenColor(PLAY_GUNMETAL_IVORY_PALETTE, '--mtg-ready');
    const [, negativeChroma, negativeHue] = tokenColor(PLAY_GUNMETAL_IVORY_PALETTE, '--mtg-negative');

    expect(pageHue).toBeGreaterThanOrEqual(40);
    expect(pageHue).toBeLessThanOrEqual(65);
    expect(pageChroma).toBeLessThanOrEqual(0.025);

    expect(accentHue).toBeGreaterThanOrEqual(70);
    expect(accentHue).toBeLessThanOrEqual(92);
    expect(accentChroma).toBeLessThanOrEqual(0.08);
    expect(accentHoverHue).toBeGreaterThanOrEqual(70);
    expect(accentHoverHue).toBeLessThanOrEqual(92);
    expect(accentHoverChroma).toBeLessThanOrEqual(0.08);
    expect(readyChroma).toBeLessThanOrEqual(0.08);

    expect(negativeHue).toBeGreaterThanOrEqual(18);
    expect(negativeHue).toBeLessThanOrEqual(36);
    expect(negativeChroma).toBeLessThanOrEqual(0.1);
  });

  it('clears WCAG AA contrast on Gunmetal & Ivory text, buttons, and band labels', () => {
    const at = (token: string) => tokenColor(PLAY_GUNMETAL_IVORY_PALETTE, token);
    expect(contrastRatio(at('--mtg-ink'), at('--mtg-surface-page'))).toBeGreaterThanOrEqual(7);
    expect(contrastRatio(at('--mtg-ink'), at('--mtg-surface-raised'))).toBeGreaterThanOrEqual(7);
    expect(contrastRatio(at('--mtg-ink-muted'), at('--mtg-surface-raised'))).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(at('--mtg-ink-faint'), at('--mtg-surface-raised'))).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(at('--mtg-accent-ink'), at('--mtg-accent'))).toBeGreaterThanOrEqual(7);
    expect(contrastRatio(at('--mtg-mat-band-far-ink'), at('--mtg-mat-band-far-lit'))).toBeGreaterThanOrEqual(
      4.5,
    );
    expect(
      contrastRatio(at('--mtg-mat-band-near-ink'), at('--mtg-mat-band-near-lit')),
    ).toBeGreaterThanOrEqual(4.5);
  });

  it('preserves seat ownership and active-turn band ordering', () => {
    const at = (token: string) => tokenColor(PLAY_GUNMETAL_IVORY_PALETTE, token);
    const farLit = at('--mtg-mat-band-far-lit');
    const far = at('--mtg-mat-band-far');
    const nearLit = at('--mtg-mat-band-near-lit');
    const near = at('--mtg-mat-band-near');
    expect(farLit[0]).toBeGreaterThan(far[0]);
    expect(far[0]).toBeGreaterThan(nearLit[0]);
    expect(nearLit[0]).toBeGreaterThan(near[0]);
    expect(contrastRatio(far, near)).toBeGreaterThanOrEqual(1.3);
  });
});
