import { describe, expect, it } from 'vitest';
import { TOUCH_TARGET_PX } from '../../src/styles/touch';
import { uiStyleSheet } from '../../src/styles/index';

describe('Constructed deck-card and deck-screen header mobile layout rules', () => {
  it('gives Constructed deck tiles generous bottom scroll clearance across coarse and short viewports', () => {
    const css = uiStyleSheet();

    // Coarse-pointer mobile/tablet: .mtg-deckcards avoids overflow clipping and adds bottom breathing room.
    expect(css).toMatch(
      /\.mtg-precon-picker \.mtg-deckcards\s*\{\s*padding:\s*6px 6px var\(--mtg-space-4\);\s*overflow:\s*visible;/,
    );
    // Landscape/short-height coarse rule adds explicit bottom space and clear shell padding.
    expect(css).toMatch(
      /\.mtg-shell__main:has\(\.mtg-precon-picker\)\s*\{\s*padding-block:\s*4px var\(--mtg-space-4\);/,
    );
    // Final deck-mobile override beats the 4px mobile/table floor inside .mtg-shell__main.
    expect(css).toMatch(
      /\.mtg-shell > \.mtg-shell__main:has\(\.mtg-precon-picker\)\s*\{\s*padding-block-end:\s*var\(--mtg-space-5\);/,
    );
    // WUBRG data-identity trim variables and accent gradients remain emitted for precon deck tiles.
    expect(css).toContain(".mtg-deckcard[data-identity='w']");
    expect(css).toContain(".mtg-deckcard[data-identity='m']");
    expect(css).toMatch(/\.mtg-precon-picker \.mtg-deckcard::before\s*\{[^}]*var\(--identity/);
  });

  it('keeps the deck-screen header centered and tall enough that touch buttons do not clip below it', () => {
    const css = uiStyleSheet();
    const minTouchHead = `${String(TOUCH_TARGET_PX + 4)}px`;

    expect(css).toMatch(/\.mtg-deck-screen > \.mtg-page-head\s*\{\s*flex:\s*none;\s*align-items:\s*center;/);
    expect(css).toMatch(
      new RegExp(
        `\\.mtg-deck-screen:has\\(\\.mtg-deck--touch\\) > \\.mtg-page-head\\s*\\{\\s*flex:\\s*none;\\s*align-items:\\s*center;\\s*padding:\\s*2px 0;\\s*min-block-size:\\s*${minTouchHead};`,
      ),
    );
  });
});
