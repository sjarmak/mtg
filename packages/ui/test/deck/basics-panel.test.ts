/** The Limited mana-base control paints the shared mana vocabulary, never raw color letters. */
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { BASICS_CAPTION, BasicsPanel, SUGGEST_BASICS_LABEL } from '../../src/routes/deck/BasicsPanel';

const COUNTS = { W: 5, U: 4, B: 3, R: 2, G: 1 } as const;

function panel(symbols: 'original' | 'local', chosen = true, collapsible = false): string {
  return renderToStaticMarkup(
    h(BasicsPanel, {
      deck: { lands: Array.from({ length: 15 }), manaBase: { landsByColor: COUNTS } },
      chosen,
      onAdjustBasics: () => undefined,
      onSuggestBasics: () => undefined,
      symbols,
      collapsible,
    }),
  );
}

describe('the mana-base land identities', () => {
  it('offers an optional closed land editor while leaving the default expanded', () => {
    const collapsed = panel('original', true, true);
    expect(collapsed).toMatch(/<details[^>]*>/);
    expect(collapsed).not.toMatch(/<details[^>]*\bopen/);
    expect(collapsed).toContain('<summary');
    expect(collapsed).toContain('Lands');
    expect(collapsed).toContain('15');
    expect(collapsed).toContain('aria-label="Add an Island"');
    expect(panel('original')).not.toContain('<details');
  });

  it('uses the five drawn offline mana glyphs with complete land names', () => {
    const html = panel('original');
    for (const [color, land] of [
      ['W', 'Plains'],
      ['U', 'Island'],
      ['B', 'Swamp'],
      ['R', 'Mountain'],
      ['G', 'Forest'],
    ] as const) {
      expect(html).toContain(`data-symbol="{${color}}"`);
      expect(html).toContain(`aria-label="${land}"`);
      expect(html).not.toContain(`class="mtg-manabar__pip">${color}<`);
    }
  });

  it('renders a nonbasic breakdown line and portals the collapsible editor when opened', () => {
    const html = renderToStaticMarkup(
      h(BasicsPanel, {
        deck: {
          lands: [
            ...Array.from({ length: 17 }, () => ({ basicLandType: 'Forest', name: 'Forest' })),
            { name: 'Endless Sands' },
          ],
          manaBase: { landsByColor: { W: 0, U: 0, B: 0, R: 8, G: 9 } },
        },
        chosen: false,
        onAdjustBasics: () => undefined,
        onSuggestBasics: () => undefined,
        collapsible: true,
      }),
    );
    expect(html).toContain('17 basic + 1 nonbasic (Endless Sands)');
  });

  it('uses the staged local symbol set through the same control', () => {
    const html = panel('local');
    for (const color of ['W', 'U', 'B', 'R', 'G'] as const) {
      expect(html).toContain(`symbols/${color}.svg`);
    }
  });
});

/**
 * `mtg-0j5aw4`. A disabled Suggest beside the single word `suggested` gave no
 * reason; the reason is that the counts on screen already are the suggestion,
 * and the button has to carry it to a screen reader as well as to the eye.
 */
describe('the mana base suggest control', () => {
  it('says why it is disabled, in the caption and as the button description', () => {
    const html = panel('original', false);
    const button = /<button[^>]*aria-label="([^"]*)"[^>]*>Suggest<\/button>/.exec(html);
    expect(button?.[1]).toBe(SUGGEST_BASICS_LABEL);
    const tag = button?.[0] ?? '';
    expect(tag).toContain('disabled=""');
    const describedBy = /aria-describedby="([^"]+)"/.exec(tag)?.[1];
    expect(describedBy).toBeDefined();
    expect(html).toContain(
      `id="${describedBy ?? ''}" class="mtg-manabar__note">${BASICS_CAPTION.suggested}<`,
    );
  });

  it("describes nothing once the counts are the player's own and Suggest is live", () => {
    const html = panel('original', true);
    const tag = /<button[^>]*>Suggest<\/button>/.exec(html)?.[0] ?? '';
    expect(tag).not.toContain('disabled');
    expect(tag).not.toContain('aria-describedby');
    expect(html).not.toContain('mtg-manabar__note');
  });
});
