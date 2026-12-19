import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { exampleCard } from '@mtg/dsl';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect } from 'vitest';
import { Card } from '../../src/card/Card';
import { uiStyleSheet } from '../../src/styles/index';
import { browserIt, launchChrome, measurePage, shutdownChrome } from '../support/chrome';

browserIt(
  'keeps full-face names and types readable at phone draft widths',
  async () => {
    const directory = await mkdtemp(join(tmpdir(), 'mtg-pack-labels-'));
    const chrome = await launchChrome(join(directory, 'chrome'));
    try {
      const card = {
        ...exampleCard('slc-skywatch-sentinel'),
        name: 'Tideglass Village Shieldbearer',
        subtypes: ['Human', 'Soldier', 'Warrior'],
      };
      const markup = renderToStaticMarkup(h(Card, { card, size: 'full' }));
      const printed = renderToStaticMarkup(
        h(Card, {
          card,
          size: 'full',
          art: {
            src: '',
            alt: '',
            presentation: 'printed-card',
            printedFrame: {
              physicalId: 'test-printed-shieldbearer',
              position: 0,
              name: card.name,
              manaCost: '{1}{W}',
              typeLine: 'Creature — Human Soldier Warrior',
              oracleText: 'Vigilance',
              power: '2',
              toughness: '3',
              loyalty: null,
            },
          },
        }),
      );
      const file = join(directory, 'labels.html');
      await writeFile(
        file,
        `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>${uiStyleSheet()}.mtg-draft { width: 330px; }.mtg-thumbs { padding: 0; }</style><div class="mtg-draft"><div class="mtg-work__scroll"><div class="mtg-thumbs">${markup}${printed}</div></div></div>`,
      );
      for (const width of [360, 390, 844]) {
        const result = (await measurePage(
          chrome.client,
          file,
          width,
          width < 600 ? 844 : 390,
          `(() => {
        const face = document.querySelector('.mtg-card');
        if (face.getBoundingClientRect().width < 152) throw Error('pack face is too narrow to read its labels');
        const next = document.querySelectorAll('.mtg-card')[1];
        if (Math.abs(next.getBoundingClientRect().top - face.getBoundingClientRect().top) > 1) throw Error('printed pack lost its two phone columns');
        return [...document.querySelectorAll('.mtg-card__name, .mtg-card__type')].map(node => ({
          text: node.textContent,
          clipped: getComputedStyle(node).whiteSpace !== 'nowrap' || getComputedStyle(node).textOverflow !== 'ellipsis' || node.scrollHeight > node.clientHeight + 1,
          outside: node.getBoundingClientRect().bottom > node.closest('.mtg-card').getBoundingClientRect().bottom + 1,
        }));
      })()`,
          'draft labels',
          '.mtg-card',
          true,
          { mobile: true, pointer: 'coarse' },
        )) as unknown as readonly { text: string; clipped: boolean; outside: boolean }[];
        expect(result.length).toBe(4);
        expect(
          result.filter((row) => row.clipped || row.outside),
          String(width),
        ).toEqual([]);
      }
    } finally {
      await shutdownChrome(chrome);
      await rm(directory, { recursive: true, force: true });
    }
  },
  120_000,
);
