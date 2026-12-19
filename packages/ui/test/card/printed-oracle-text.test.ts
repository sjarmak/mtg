// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { basicLand, parseCard } from '@mtg/dsl';
import type { Card as DslCard, CardInput } from '@mtg/dsl';
import type { Action } from '@mtg/kernel';
import { scenario } from '@mtg/kernel';
import { Card, faceDetailText } from '../../src/card/Card';
import type { CardArt } from '../../src/card/ArtSlot';
import { missingPrintedCardArt } from '../../src/card/printed-card-art';
import { filterPool, indexPool, WHOLE_POOL, withText } from '../../src/routes/deck/pool-filter';
import { choiceText } from '../../src/routes/play/prompt';

afterEach(cleanup);

const RENDERED = 'Draw a number of cards equal to the value chosen for X.';
const ORACLE = 'Target player draws X cards.';

const MIND_SPRING: DslCard = parseCard({
  kind: 'sorcery',
  id: 'tst-mind-spring',
  name: 'Mind Spring',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 1 },
  colors: ['U'],
  manaCost: { hasX: true, U: 2 },
  effects: [{ kind: 'drawCards', count: { kind: 'chosenX' }, target: { kind: 'noTarget' } }],
} as CardInput);

function printedArt(oracleText: string | null): CardArt {
  return {
    src: '',
    alt: 'Mind Spring illustration',
    presentation: 'printed-card',
    printedFrame: {
      physicalId: 'tst-mind-spring-print',
      position: 1,
      name: 'Mind Spring',
      manaCost: '{X}{U}{U}',
      typeLine: 'Sorcery',
      oracleText,
      power: null,
      toughness: null,
      loyalty: null,
    },
  };
}

describe('printed cards show their pinned Oracle text', () => {
  it('renders the DSL text the compiler produced, which is not the Oracle text', () => {
    expect(faceDetailText(MIND_SPRING)).toContain(RENDERED);
  });

  it('describes the face with Oracle text for a printed card and the rendering for a generated one', () => {
    const printed = faceDetailText(MIND_SPRING, printedArt(ORACLE));
    expect(printed).toContain(ORACLE);
    expect(printed).not.toContain(RENDERED);
    expect(faceDetailText(MIND_SPRING, null)).toContain(RENDERED);
  });

  it('puts the Oracle text in the face aria-description', () => {
    const markup = renderToStaticMarkup(
      h(Card, { card: MIND_SPRING, art: printedArt(ORACLE), size: 'board' }),
    );
    const description = /aria-description="([^"]*)"/.exec(markup)?.[1] ?? '';
    expect(description).toContain(ORACLE);
    expect(description).not.toContain(RENDERED);
  });

  it('searches the Oracle wording for a printed card and the rendering for a generated one', () => {
    const find = (text: string, art: CardArt | null): number =>
      filterPool(
        indexPool([MIND_SPRING], () => art),
        withText(WHOLE_POOL, text),
      ).length;
    expect(find('draws x cards', printedArt(ORACLE))).toBe(1);
    expect(find('value chosen', printedArt(ORACLE))).toBe(0);
    expect(find('value chosen', null)).toBe(1);
    expect(find('draws x cards', null)).toBe(0);
  });

  it('prompts with the Oracle text for a printed card and the rendering otherwise', () => {
    const state = scenario({
      active: 0,
      seed: 'ui/printed-oracle/prompt',
      battlefield: [{ card: basicLand('Island', 'TST', 80), controller: 0 }],
      hands: [[MIND_SPRING], []],
      libraries: [[], []],
    }).state;
    const oid = state.players[0].hand[0]!;
    const action = { type: 'answerMay', player: 0, oid, answer: true } as unknown as Action;
    const names = ['You', 'Opponent'] as const;
    expect(choiceText(state, names, action, () => printedArt(ORACLE)).detail).toBe(ORACLE);
    expect(choiceText(state, names, action).detail).toBe(RENDERED);
  });

  it('draws the Oracle text in the rules box', () => {
    render(h(Card, { card: MIND_SPRING, art: printedArt(ORACLE), size: 'full' }));
    expect(screen.getAllByText(ORACLE).length).toBeGreaterThan(0);
  });

  it('shows an empty rules box, everywhere, for a printed frame with no Oracle text', () => {
    const art = printedArt(null);
    expect(faceDetailText(MIND_SPRING, art)).not.toContain(RENDERED);
    expect(
      filterPool(
        indexPool([MIND_SPRING], () => art),
        withText(WHOLE_POOL, 'chosen'),
      ).length,
    ).toBe(0);
    const markup = renderToStaticMarkup(h(Card, { card: MIND_SPRING, art, size: 'full' }));
    expect(markup).toMatch(/<span[^>]*data-region="rules"[^>]*><\/span>/);
    expect(markup).not.toContain('chosen for X');
  });

  it('builds the missing-print art for an uncatalogued object with no Oracle text', () => {
    const art = missingPrintedCardArt({
      oid: 'o1',
      name: 'Pegasus',
      typeLine: 'Token Creature — Pegasus',
      power: 1,
      toughness: 1,
      tapped: false,
      attacking: false,
      damage: 0,
      controller: 0,
      counters: {},
    });
    expect(art.printedFrame?.oracleText).toBeNull();
    expect(faceDetailText(MIND_SPRING, art)).not.toContain(RENDERED);
  });

  it('italicizes only the parenthetical reminder text and leaves trailing rules text roman', () => {
    const proliferateDraw: DslCard = parseCard({
      kind: 'instant',
      id: 'tst-proliferate-draw',
      name: 'Mind Spring',
      rarity: 'common',
      set: { code: 'TST', collectorNumber: 45 },
      colors: ['U'],
      manaCost: { generic: 2, U: 1 },
      effects: [
        { kind: 'proliferate', printedReminder: true },
        { kind: 'drawCards', count: 1, target: { kind: 'noTarget' } },
      ],
    } as CardInput);
    const markup = renderToStaticMarkup(h(Card, { card: proliferateDraw, size: 'full' }));
    const glosses = [...markup.matchAll(/<span class="mtg-card__gloss">([^<]*)<\/span>/gu)].map((m) => m[1]);
    expect(glosses).toEqual([
      '(Choose any number of permanents and/or players, then give each another counter of each kind already there.) ',
    ]);
    expect(markup).toContain('</span>Draw a card.</span>');
  });
});
