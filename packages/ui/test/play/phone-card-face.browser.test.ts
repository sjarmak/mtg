// @vitest-environment node
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { basicLand, EXAMPLE_CARDS, isCreature, parseCard } from '@mtg/dsl';
import { expect } from 'vitest';
import { CardSlot, CardSlotPhonePlay } from '../../src/board/CardSlot';
import { uiStyleSheet } from '../../src/styles/index';
import { browserIt, launchChrome, measurePage, shutdownChrome } from '../support/chrome';

const creature = EXAMPLE_CARDS.find(isCreature)!;
const nonbasic = parseCard({
  kind: 'land',
  id: 'tst-shrine-well',
  name: 'Shrine Well',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 2 },
  producesMana: ['U'],
});

function page(phone: boolean): string {
  const markup = renderToStaticMarkup(
    h(
      'div',
      { className: 'mtg-play', 'data-phone-play': phone || undefined },
      h(
        CardSlotPhonePlay.Provider,
        { value: phone },
        h(
          'div',
          { style: { width: '44px', height: '62px' }, className: 'mtg-command' },
          h(CardSlot, { kind: 'hand', card: creature }),
        ),
        h(
          'div',
          { style: { width: '48px', height: '67px' } },
          h(CardSlot, { kind: 'hand', card: basicLand('Mountain', 'TST', 1) }),
        ),
        h(
          'div',
          { style: { width: '76px', height: '106px' } },
          h(CardSlot, { kind: 'hand', card: nonbasic }),
        ),
      ),
    ),
  );
  return `<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>${uiStyleSheet()}
    .mtg-play .mtg-slot[data-slot='hand'] { width: 100%; height: 100%; min-width: 0; }
    .mtg-play .mtg-slot[data-slot='hand'] > .mtg-card { width: 100%; height: 100%; }
  </style><div class="mtg-shell" data-mtg-mode="play">${markup}</div>`;
}

const MEASURE = `({ cards: Array.from(document.querySelectorAll('.mtg-slot > .mtg-card'), (card) => {
  const art = card.querySelector('[data-region="art"]');
  const type = card.querySelector('[data-region="type"]');
  const last = type?.getBoundingClientRect().height ? type : art;
  const title = card.querySelector('[data-region="title"]');
  const mana = card.querySelector('.mtg-cost, .mtg-card__mana');
  const pending = art.querySelector('.mtg-art__pending-label');
  return {
    typeVisible: Boolean(type?.getBoundingClientRect().height),
    bottomGap: card.getBoundingClientRect().bottom - last.getBoundingClientRect().bottom,
    manaOnTitle: title.contains(mana),
    manaAboveArt: mana !== null && mana.getBoundingClientRect().bottom <= art.getBoundingClientRect().top,
    pendingFits: pending.clientWidth >= pending.scrollWidth && pending.clientHeight >= pending.scrollHeight &&
      pending.getBoundingClientRect().width <= art.getBoundingClientRect().width,
  };
}) })`;

browserIt(
  'fills phone miniatures while keeping mana and the pending label out of each other’s way',
  async () => {
    const directory = await mkdtemp(join(tmpdir(), 'mtg-phone-card-face-'));
    try {
      const chrome = await launchChrome(directory);
      try {
        const file = join(directory, 'cards.html');
        await writeFile(file, page(true));
        for (const [width, height] of [
          [390, 844],
          [844, 390],
        ] as const) {
          const { cards: reading } = await measurePage(
            chrome.client,
            file,
            width,
            height,
            MEASURE,
            `${width}x${height}`,
            '.mtg-card',
            true,
            { mobile: true, pointer: 'coarse' },
          );
          expect.soft(reading).toEqual([
            {
              typeVisible: false,
              bottomGap: expect.any(Number),
              manaOnTitle: true,
              manaAboveArt: true,
              pendingFits: true,
            },
            {
              typeVisible: false,
              bottomGap: expect.any(Number),
              manaOnTitle: true,
              manaAboveArt: true,
              pendingFits: true,
            },
            {
              typeVisible: true,
              bottomGap: expect.any(Number),
              manaOnTitle: true,
              manaAboveArt: true,
              pendingFits: true,
            },
          ]);
          for (const { bottomGap } of reading as { bottomGap: number }[]) {
            expect.soft(bottomGap).toBeGreaterThanOrEqual(0);
            expect.soft(bottomGap).toBeLessThanOrEqual(4);
          }
        }
      } finally {
        await shutdownChrome(chrome);
      }
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  },
  120_000,
);
