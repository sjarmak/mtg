// @vitest-environment node
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect } from 'vitest';
import { browserIt, launchChrome, measurePage, shutdownChrome } from '../support/chrome';
import { livePage } from '../support/live-page';

const entry = fileURLToPath(new URL('./land-overflow-live-entry.ts', import.meta.url));

interface Reading {
  readonly sparse: boolean;
  readonly lands: { readonly label: string; readonly separate: boolean; readonly reachable: boolean };
  readonly folded: string;
  readonly preserved: boolean;
  readonly revealed: boolean;
  readonly restored: boolean;
  readonly expanded: boolean;
  readonly spells: boolean;
  readonly cleared: boolean;
}

browserIt(
  'offers a separate land control only when either permanent row overflows',
  async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mtg-land-overflow-'));
    const file = join(dir, 'lands.html');
    await writeFile(file, await livePage(entry, 'Land overflow'));
    const chrome = await launchChrome(join(dir, 'chrome'));
    try {
      for (const [width, height] of [
        [844, 390],
        [390, 844],
        [1024, 768],
        [1280, 800],
        [1440, 900],
      ] as const) {
        const seen = (await measurePage(
          chrome.client,
          file,
          width,
          height,
          `(async () => {
        const settle = async () => { for (let i = 0; i < 5; i++) await new Promise(requestAnimationFrame); };
        const click = async label => {
          [...document.querySelectorAll('button')].find(b => b.textContent === label).click();
          await settle();
        };
        await settle();
        const toggle = () => document.querySelector('.mtg-lands-toggle');
        const sparse = !!toggle();
        await click('lands');
        const control = toggle();
        const box = control?.getBoundingClientRect();
        const tile = document.querySelector('.mtg-lands .mtg-slot')?.getBoundingClientRect();
        const lands = {
          label: control?.textContent.trim() ?? '',
          separate: !!box && !!tile && box.right <= tile.left,
          reachable: !!box && control.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)),
        };
        control?.click(); await settle();
        const folded = toggle()?.textContent.trim() ?? '';
        const preserved = !!document.querySelector('[data-permanent-key="spell-0"]') && !document.querySelector('[data-permanent-key="land-0"]');
        await click('Reveal target');
        const revealed = !!document.querySelector('[data-permanent-key="land-0"]') && toggle()?.disabled === true;
        await click('Reveal target');
        const restored = !document.querySelector('[data-permanent-key="land-0"]');
        toggle()?.click(); await settle();
        const expanded = !!document.querySelector('[data-permanent-key="land-0"]');
        await click('spells');
        const spells = !!toggle();
        await click('sparse');
        const cleared = !toggle();
        return { sparse, lands, folded, preserved, revealed, restored, expanded, spells, cleared };
      })()`,
          'land toggle',
          undefined,
          true,
          { mobile: width < 1024, pointer: 'coarse' },
        )) as unknown as Reading;
        const at = `${String(width)}x${String(height)}`;
        expect(seen.sparse, at).toBe(false);
        expect(seen.lands, at).toEqual({ label: '▾', separate: true, reachable: true });
        expect(seen.folded, at).toBe('▸ 30 lands');
        expect(seen.preserved, at).toBe(true);
        expect(seen.revealed, at).toBe(true);
        expect(seen.restored, at).toBe(true);
        expect(seen.expanded, at).toBe(true);
        expect(seen.spells, at).toBe(true);
        expect(seen.cleared, at).toBe(true);
      }
    } finally {
      await shutdownChrome(chrome);
      await rm(dir, { recursive: true, force: true });
    }
  },
  120_000,
);

browserIt(
  'keeps near-threshold controls stable and responds to a board resize without new cards',
  async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mtg-land-boundary-'));
    const file = join(dir, 'lands.html');
    await writeFile(file, await livePage(entry, 'Land boundary'));
    const chrome = await launchChrome(join(dir, 'chrome'));
    try {
      const seen = await measurePage(
        chrome.client,
        file,
        844,
        390,
        `(async () => {
          const settle = async () => {for(let i=0;i<5;i++) await new Promise(requestAnimationFrame)};
          const click = async label => {
            [...document.querySelectorAll('button')].find(b=>b.textContent===label).click();
            await settle();
          };
          const failures = [];
          const countInput = document.querySelector('select');
          const selectCount = async count => {
            countInput.value=String(count);
            countInput.dispatchEvent(new Event('change',{bubbles:true}));
            await settle();
          };
          for(const count of [1,4,5,8,12]) {
            await selectCount(count);
            const samples = [];
            for(let frame=0;frame<6;frame++) {
              await new Promise(requestAnimationFrame);
              samples.push(!!document.querySelector('.mtg-lands-toggle'));
            }
            if(samples.some(value=>value!==samples[0])) failures.push({count,samples});
          }
          const board = document.querySelector('.mtg-play');
          await selectCount(4);
          for(let width=300;width<=750;width+=50) {
            board.style.width=width+'px'; await settle();
            const samples = [];
            for(let frame=0;frame<6;frame++) {
              await new Promise(requestAnimationFrame);
              samples.push(!!document.querySelector('.mtg-lands-toggle'));
            }
            if(samples.some(value=>value!==samples[0])) failures.push({width,samples});
          }
          board.style.width=''; await click('sparse');
          board.style.width='180px'; await settle();
          const narrow = !!document.querySelector('.mtg-lands-toggle');
          board.style.width=''; await settle();
          const restored = !document.querySelector('.mtg-lands-toggle');
          return {failures,narrow,restored};
        })()`,
        'land boundary',
        undefined,
        true,
        { mobile: true, pointer: 'coarse' },
      );
      expect(seen['failures']).toEqual([]);
      expect(seen['narrow']).toBe(true);
      expect(seen['restored']).toBe(true);
    } finally {
      await shutdownChrome(chrome);
      await rm(dir, { recursive: true, force: true });
    }
  },
  120_000,
);
