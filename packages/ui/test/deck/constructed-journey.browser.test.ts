// @vitest-environment node
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect } from 'vitest';
import { livePage } from '../support/live-page';
import { browserIt, cleanupTarget, launchChrome, shutdownChrome } from '../support/chrome';

const ENTRY = fileURLToPath(new URL('./live-constructed-journey-entry.ts', import.meta.url));
const VIEWPORTS = [
  [390, 844],
  [844, 390],
  [1024, 768],
  [1440, 900],
] as const;

for (const [width, height] of VIEWPORTS) {
  browserIt(
    `Constructed editing journey at ${String(width)}×${String(height)}`,
    async () => {
      const directory = await mkdtemp(join(tmpdir(), 'mtg-constructed-journey-'));
      const profile = await mkdtemp(join(tmpdir(), 'mtg-constructed-profile-'));
      const chrome = await launchChrome(profile);
      let targetId = '';
      let sessionId = '';
      const evaluate = async <T>(expression: string): Promise<T> => {
        const result = await chrome.client.call(
          'Runtime.evaluate',
          {
            expression,
            returnByValue: true,
            awaitPromise: true,
          },
          sessionId,
          30_000,
        );
        if (result['exceptionDetails'] !== undefined)
          throw new Error(JSON.stringify(result['exceptionDetails']));
        return (result['result'] as { value: T }).value;
      };
      const frame = () => evaluate('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))');
      const waitFor = (predicate: string) =>
        evaluate(`new Promise((resolve, reject) => {
      const end = Date.now() + 20000;
      const check = () => {
        if (${predicate}) return requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)));
        if (Date.now() > end) return reject(new Error('State not reached: ' + ${JSON.stringify(predicate)}));
        setTimeout(check, 30);
      }; check();
    })`);
      const press = async (selector: string, touchHeight = 43): Promise<void> => {
        const point = await evaluate<{ x: number; y: number; height: number }>(`(async () => {
        const nodes = [...document.querySelectorAll(${JSON.stringify(selector)})].filter(n => n.getClientRects().length && getComputedStyle(n).visibility !== 'hidden');
        if (nodes.length !== 1) throw new Error('Expected one control: ' + ${JSON.stringify(selector)} + ', got ' + nodes.length);
        const node = nodes[0];
        if (node.disabled) throw new Error('Disabled control: ' + ${JSON.stringify(selector)});
        node.scrollIntoView({block:'center', inline:'nearest'});
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const b = node.getBoundingClientRect();
        let left = Math.max(0, b.left), right = Math.min(innerWidth, b.right);
        let top = Math.max(0, b.top), bottom = Math.min(innerHeight, b.bottom);
        for (let parent = node.parentElement; parent; parent = parent.parentElement) {
          const s = getComputedStyle(parent), r = parent.getBoundingClientRect();
          if (/auto|scroll|hidden|clip/.test(s.overflowX)) { left = Math.max(left, r.left); right = Math.min(right, r.right); }
          if (/auto|scroll|hidden|clip/.test(s.overflowY)) { top = Math.max(top, r.top); bottom = Math.min(bottom, r.bottom); }
          if (s.position === 'fixed') break;
        }
        if (right <= left || bottom <= top) throw new Error('Clipped control: ' + ${JSON.stringify(selector)});
        if (!node.matches('.mtg-card, textarea, .mtg-sample__choose') && (bottom - top < b.height - 1 || right - left < b.width - 1)) throw new Error('Clipped control: ' + ${JSON.stringify(selector)} + ' ' + JSON.stringify(b.toJSON()));
        const x = (left + right) / 2, y = (top + bottom) / 2;
        const hit = document.elementFromPoint(x,y);
        if (hit !== node && !node.contains(hit)) throw new Error('Covered control: ' + ${JSON.stringify(selector)} + ' by ' + hit?.outerHTML);
        if (!node.matches('.mtg-card, textarea, .mtg-sample__choose')) {
          const style = getComputedStyle(node);
          const radius = Math.max(...[style.borderTopLeftRadius, style.borderTopRightRadius, style.borderBottomLeftRadius, style.borderBottomRightRadius].map(n => parseFloat(n) || 0));
          const insetX = Math.min((right - left) / 2, Math.max(3, radius));
          const insetY = Math.min((bottom - top) / 2, Math.max(3, radius));
          for (const px of [left + insetX, x, right - insetX]) for (const py of [top + insetY, y, bottom - insetY]) {
            const corner = document.elementFromPoint(px,py);
            if (corner !== node && !node.contains(corner)) throw new Error('Covered control edge: ' + ${JSON.stringify(selector)} + ' by ' + corner?.outerHTML);
          }
        }
        return {x,y,height:bottom-top};
      })()`);
        if (width < 1200) {
          expect(point.height, selector).toBeGreaterThanOrEqual(touchHeight);
          await chrome.client.call(
            'Input.dispatchTouchEvent',
            { type: 'touchStart', touchPoints: [{ x: point.x, y: point.y }] },
            sessionId,
          );
          await chrome.client.call(
            'Input.dispatchTouchEvent',
            { type: 'touchEnd', touchPoints: [] },
            sessionId,
          );
        } else {
          await chrome.client.call(
            'Input.dispatchMouseEvent',
            { type: 'mousePressed', button: 'left', clickCount: 1, ...point },
            sessionId,
          );
          await chrome.client.call(
            'Input.dispatchMouseEvent',
            { type: 'mouseReleased', button: 'left', clickCount: 1, ...point },
            sessionId,
          );
        }
        await frame();
      };
      const named = (name: string, tag = 'button') => `${tag}[aria-label=${JSON.stringify(name)}]`;
      const click = async (text: string, scope = '', touchHeight = 43) => {
        await evaluate(`(() => {
        for (const n of document.querySelectorAll('[data-journey-name]')) n.removeAttribute('data-journey-name');
        for (const n of document.querySelectorAll(${JSON.stringify(`${scope} button, ${scope} summary, ${scope} a`)})) {
        if (n.textContent.trim() === ${JSON.stringify(text)}) n.setAttribute('data-journey-name', ${JSON.stringify(text)});
      } })()`);
        await press(`${scope} [data-journey-name=${JSON.stringify(text)}]`, touchHeight);
      };
      const type = async (selector: string, value: string) => {
        await press(selector);
        await chrome.client.call(
          'Input.dispatchKeyEvent',
          { type: 'rawKeyDown', key: 'a', code: 'KeyA', modifiers: 2, windowsVirtualKeyCode: 65 },
          sessionId,
        );
        await chrome.client.call(
          'Input.dispatchKeyEvent',
          { type: 'keyUp', key: 'a', code: 'KeyA', modifiers: 2 },
          sessionId,
        );
        await chrome.client.call('Input.insertText', { text: value }, sessionId);
        await frame();
      };
      const tools = async (open: boolean) => {
        const visible = await evaluate<boolean>(
          `document.querySelector('.mtg-builder-tools-toggle')?.getClientRects().length > 0`,
        );
        if (
          visible &&
          (await evaluate(
            `document.querySelector('.mtg-builder-tools-toggle').getAttribute('aria-expanded')`,
          )) !== String(open)
        ) {
          await click(open ? 'Tools' : 'Close tools');
        }
      };
      const pane = async (kind: 'deck' | 'pool') => {
        if (
          await evaluate<boolean>(
            `document.querySelector('.mtg-builder__switch')?.getClientRects().length > 0`,
          )
        ) {
          const button = `.mtg-builder__switch .mtg-builder__switch-btn:${kind === 'deck' ? 'first' : 'last'}-child`;
          if (
            (await evaluate(
              `document.querySelector(${JSON.stringify(button)}).getAttribute('aria-pressed')`,
            )) !== 'true'
          )
            await press(button);
        }
      };
      const disclosure = async (scope: string, open: boolean) => {
        if (
          await evaluate<boolean>(
            `document.querySelector(${JSON.stringify(scope)})?.getClientRects().length > 0`,
          )
        ) {
          if ((await evaluate(`document.querySelector(${JSON.stringify(scope)}).open`)) !== open)
            await press(`${scope} > summary`);
        }
      };
      const select = async (selector: string, value: string) => {
        await waitFor(`document.querySelector(${JSON.stringify(selector)}) !== null`);
        const state = await evaluate<{ index: number; values: string[] }>(`(() => {
          const n = document.querySelector(${JSON.stringify(selector)});
          n.scrollIntoView({block:'nearest'});
          const b = n.getBoundingClientRect();
          const hit = document.elementFromPoint(b.x + b.width/2, b.y + b.height/2);
          if (!n.contains(hit) && hit !== n) throw new Error('Select is covered: ' + ${JSON.stringify(selector)});
          n.focus();
          return {index:n.selectedIndex, values:[...n.options].map(n => n.value)};
        })()`);
        const index = state.values.indexOf(value);
        expect(index).toBeGreaterThanOrEqual(0);
        const direction = index > state.index ? 1 : -1;
        const key = direction === 1 ? 'ArrowDown' : 'ArrowUp';
        for (let at = state.index; at !== index; at += direction) {
          await evaluate(`document.querySelector(${JSON.stringify(selector)}).focus()`);
          await chrome.client.call(
            'Input.dispatchKeyEvent',
            { type: 'rawKeyDown', key, code: key, windowsVirtualKeyCode: direction === 1 ? 40 : 38 },
            sessionId,
          );
          await chrome.client.call('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key }, sessionId);
          await waitFor(
            `document.querySelector(${JSON.stringify(selector)})?.value === ${JSON.stringify(state.values[at + direction])}`,
          );
        }
        expect(await evaluate(`document.querySelector(${JSON.stringify(selector)}).value`)).toBe(value);
      };
      const PILLS: Record<string, string> = {
        color: 'Color',
        cardType: 'Type',
        rarity: 'Rarity',
        manaValue: 'Mana',
      };
      const groupBy = async (pane: string, grouping: string) => {
        if (width < 1200) await click(PILLS[grouping]!, `[aria-label="${pane}, Group by"]`);
        else await select(named(`${pane}, Group by`, 'select'), grouping);
      };
      try {
        const file = join(directory, 'journey.html');
        await writeFile(file, await livePage(ENTRY, 'Constructed journey'), 'utf8');
        targetId = String(
          (await chrome.client.call('Target.createTarget', { url: 'about:blank' }))['targetId'],
        );
        sessionId = String(
          (await chrome.client.call('Target.attachToTarget', { targetId, flatten: true }))['sessionId'],
        );
        await chrome.client.call('Page.enable', {}, sessionId);
        await chrome.client.call('Runtime.enable', {}, sessionId);
        await chrome.client.call(
          'Emulation.setDeviceMetricsOverride',
          { width, height, deviceScaleFactor: 1, mobile: width < 1200 },
          sessionId,
        );
        await chrome.client.call(
          'Emulation.setEmulatedMedia',
          {
            features: [
              { name: 'pointer', value: width < 1200 ? 'coarse' : 'fine' },
              { name: 'any-pointer', value: width < 1200 ? 'coarse' : 'fine' },
              { name: 'prefers-reduced-motion', value: 'reduce' },
            ],
          },
          sessionId,
        );
        await chrome.client.call('Emulation.setTouchEmulationEnabled', { enabled: width < 1200 }, sessionId);
        await chrome.client.call(
          'Page.navigate',
          { url: `${pathToFileURL(file).href}#/play/constructed` },
          sessionId,
        );
        await waitFor(`document.querySelector('[aria-label="Selected matchup"]') !== null`);
        await waitFor(`document.querySelector('select[aria-label="Playing with"]') !== null`);
        await type('[aria-label="Search formats"]', 'no-matching-format');
        expect(await evaluate(`document.querySelector('[role="listbox"]').textContent`)).toContain(
          'No matching formats',
        );
        await press(named('Clear format search'));
        await select(named('Playing with', 'select'), 'reflection');
        await waitFor(`document.body.textContent.includes('This set ships no decks to play.')`);
        await select(named('Playing with', 'select'), 'tideglass');
        await waitFor(`document.querySelector('[aria-label="Selected matchup"]') !== null`);
        const deckValue = (child: number) =>
          evaluate<string>(
            `document.querySelector('.mtg-deck-setup > label:nth-child(${String(child)}) select').value`,
          );
        const coarse = width < 1200;
        if (coarse) {
          if ((await deckValue(1)) !== 'journey-2')
            await click('Use this deck', '.mtg-deckcard[aria-label="Deep current"]');
          if ((await deckValue(2)) !== 'journey-0')
            await click('vs Opponent', '.mtg-deckcard[aria-label="Reef patrol"]');
        } else {
          await select('.mtg-deck-setup > label:nth-child(1) select', 'journey-2');
          await select('.mtg-deck-setup > label:nth-child(2) select', 'journey-0');
        }
        await select('.mtg-deck-setup__actions select', 'greedy');
        const [yours, theirs] = [await deckValue(1), await deckValue(2)];
        expect([yours, theirs]).toEqual(['journey-2', 'journey-0']);
        await press(named('Swap decks'));
        expect(await deckValue(1)).toBe(theirs);
        expect(await deckValue(2)).toBe(yours);
        await click('Use this deck', '.mtg-deckcard[aria-label="Storm watch"]');
        expect(
          await evaluate(`document.querySelector('.mtg-deck-setup > label:nth-child(1) select').value`),
        ).toBe('journey-1');
        await click('vs Opponent', '.mtg-deckcard[aria-label="Reef patrol"]');
        expect(
          await evaluate(`document.querySelector('.mtg-deck-setup > label:nth-child(2) select').value`),
        ).toBe('journey-0');
        for (const mode of ['Draft', 'Sealed', 'Commander', 'Momir', 'Constructed']) {
          await click(mode, '.mtg-subs');
          await waitFor(`location.hash.startsWith('#/play/${mode.toLowerCase()}')`);
          expect(
            await evaluate(`document.querySelector('.mtg-subs [aria-current="page"]').textContent`),
          ).toBe(mode);
        }
        await click('Play against bot');
        await waitFor(`document.body.textContent.includes('Roll for first')`);
        await chrome.client.call(
          'Page.navigate',
          { url: `${pathToFileURL(file).href}#/customize/decks` },
          sessionId,
        );
        await waitFor(`[...document.querySelectorAll('button')].some(n => n.textContent === 'New deck')`);
        expect(await evaluate(`document.querySelector('[data-builder="constructed"]') === null`)).toBe(true);
        // The compact landscape shelf uses a 34px button. Preserve the usual
        // touch target assertions for controls inside the editor.
        await click('New deck', '.mtg-page-head', height <= 480 ? 34 : 43);
        await waitFor(`location.hash === '#/customize/decks?open=build'`);
        await waitFor(`document.querySelector('[data-builder="constructed"]') !== null`);
        await waitFor(`[...document.querySelectorAll('button')].some(n => n.textContent === 'Reef patrol')`);
        if (coarse) await press('.mtg-builder-lands-toggle');
        const initialLands = await evaluate<string>(
          `document.querySelector('.mtg-manabar__total').textContent`,
        );
        const counts = () =>
          evaluate<number[]>(
            `[...document.querySelectorAll('.mtg-manabar__count')].map(n => Number(n.textContent))`,
          );
        const initialCounts = await counts();
        for (const [index, land] of ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'].entries()) {
          await press(named(`Add ${land === 'Island' ? 'an' : 'a'} ${land}`));
          expect(await counts()).toEqual(initialCounts.map((n, i) => n + (i === index ? 1 : 0)));
          await press(named(`Cut ${land === 'Island' ? 'an' : 'a'} ${land}`));
          expect(await counts()).toEqual(initialCounts);
        }
        expect(await evaluate(`document.querySelector('.mtg-manabar__total').textContent`)).toBe(
          initialLands,
        );
        await press(named('Add a Forest'));
        await press(named(coarse ? 'Auto lands' : 'Suggest a mana base'));
        expect(await counts()).toEqual(initialCounts);
        if (coarse) await click('Done', '.mtg-builder-lands-popover');
        await pane('deck');
        await click('Reef patrol');
        expect(
          await evaluate(`document.querySelector('[data-pane="deck"] .mtg-deck__pane-note').textContent`),
        ).toContain('60 of 60');
        await pane('pool');
        const filterToggle = '.mtg-builder-filters__toggle';
        if (await evaluate<boolean>(`document.querySelector('${filterToggle}').getClientRects().length > 0`))
          await press(filterToggle);
        await type('#mtg-pool-search', 'no-such-card-journey');
        expect(await evaluate(`document.querySelector('[data-pane="pool"]').textContent`)).toContain(
          'No card matches',
        );
        await click('Show every card');
        for (const color of ['White', 'Blue', 'Black', 'Red', 'Green', 'Colorless']) {
          await press(named(color));
          expect(
            await evaluate(
              `document.querySelector(${JSON.stringify(named(color))}).getAttribute('aria-pressed')`,
            ),
          ).toBe('true');
          await press(named(color));
        }
        // The editor pool is scoped to the selected set (TGR), so other staged sets (REF) stay out (#538).
        expect(
          await evaluate(
            `[...document.querySelectorAll('[aria-label="Narrow the pool"] button')].some(n => n.textContent === 'REF')`,
          ),
        ).toBe(false);
        await type('#mtg-pool-search', 'Saltshrine Acolyte');
        if (
          await evaluate<boolean>(`document.querySelector('${filterToggle}').getClientRects().length > 0`)
        ) {
          if (
            await evaluate<boolean>(
              `document.querySelector('.mtg-builder-filters__head')?.getClientRects().length > 0`,
            )
          )
            await click('Done', '.mtg-builder-filters__head');
          else await press(filterToggle);
        }
        const poolCard = '[data-pane="pool"] .mtg-card';
        await press(poolCard);
        const inspector = coarse ? '.mtg-fullview' : '.mtg-builder-inspector';
        const actions = coarse ? '.mtg-builder-touch__fullview-controls' : '.mtg-builder-inspector__actions';
        if (coarse) await press(named('Inspect Saltshrine Acolyte'));
        expect(
          await evaluate(
            `document.querySelector('${inspector}').textContent + document.querySelector('${inspector}').getAttribute('aria-label')`,
          ),
        ).toContain('Saltshrine Acolyte');
        if (!coarse) await press(`${inspector} ${named('Play another Saltshrine Acolyte')}`);
        expect(await evaluate(`document.querySelector('${actions}').textContent`)).toContain(
          coarse ? '4/4 in deck' : '4 in deck',
        );
        expect(
          await evaluate(
            `document.querySelector('${inspector} ${named('Play another Saltshrine Acolyte')}').disabled`,
          ),
        ).toBe(true);
        await press(`${inspector} ${named('Cut a Saltshrine Acolyte')}`);
        if (coarse) await press('.mtg-fullview__close');
        await disclosure('[data-pane="pool"] .mtg-pane-controls', true);
        await click('Compact list', '[data-pane="pool"]');
        expect(await evaluate(`document.querySelector('[data-pane="pool"] .mtg-strips') !== null`)).toBe(
          true,
        );
        for (const grouping of ['color', 'cardType', 'rarity', 'manaValue']) {
          await groupBy('Playable cards', grouping);
        }
        await click('Full cards', '[data-pane="pool"]');
        await disclosure('[data-pane="pool"] .mtg-pane-controls', false);
        await pane('deck');
        await disclosure('[data-pane="deck"] .mtg-pane-controls', true);
        await click('Decklist', '[data-pane="deck"]');
        expect(await evaluate(`document.querySelector('[data-pane="deck"] .mtg-decklines') !== null`)).toBe(
          true,
        );
        for (const grouping of ['color', 'cardType', 'rarity', 'manaValue']) {
          await groupBy('Your deck', grouping);
        }
        await click('Full cards', '[data-pane="deck"]');
        await disclosure('[data-pane="deck"] .mtg-pane-controls', false);
        if (width >= 1200) {
          for (const label of ['Your deck', 'Playable cards']) {
            await press(named(`Expand ${label}`));
            expect(
              await evaluate(
                `document.querySelector(${JSON.stringify(named('Restore split view'))}).getAttribute('aria-pressed')`,
              ),
            ).toBe('true');
            await press(named('Restore split view'));
          }
          const splitter = '[role="separator"][aria-label="Resize the pool and the deck"]';
          await press(splitter);
          const before = await evaluate<number>(
            `Number(document.querySelector('${splitter}').getAttribute('aria-valuenow'))`,
          );
          await chrome.client.call(
            'Input.dispatchKeyEvent',
            { type: 'rawKeyDown', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 },
            sessionId,
          );
          await chrome.client.call(
            'Input.dispatchKeyEvent',
            { type: 'keyUp', key: 'ArrowRight', code: 'ArrowRight' },
            sessionId,
          );
          await frame();
          expect(
            await evaluate<number>(
              `Number(document.querySelector('${splitter}').getAttribute('aria-valuenow'))`,
            ),
          ).toBeGreaterThan(before);
          await chrome.client.call(
            'Input.dispatchKeyEvent',
            { type: 'rawKeyDown', key: 'Home', code: 'Home', windowsVirtualKeyCode: 36 },
            sessionId,
          );
          await chrome.client.call(
            'Input.dispatchKeyEvent',
            { type: 'keyUp', key: 'Home', code: 'Home' },
            sessionId,
          );
          await frame();
          expect(
            await evaluate<number>(
              `Number(document.querySelector('${splitter}').getAttribute('aria-valuenow'))`,
            ),
          ).toBe(before);
        }
        await click('Sample hand');
        expect(
          await evaluate(`document.querySelector('[aria-label="Cards in the sample hand"]').children.length`),
        ).toBe(7);
        await type('.mtg-sample__seed input', 'journey-asymmetric-seed');
        const seededHand = await evaluate<string>(
          `document.querySelector('[aria-label="Cards in the sample hand"]').textContent`,
        );
        await type('.mtg-sample__seed input', 'journey-other-seed');
        await type('.mtg-sample__seed input', 'journey-asymmetric-seed');
        expect(
          await evaluate(`document.querySelector('[aria-label="Cards in the sample hand"]').textContent`),
        ).toBe(seededHand);
        await click('On the draw');
        expect(await evaluate(`document.querySelector('[aria-label="First draw"]') !== null`)).toBe(true);
        await click('On the play');
        await click('Mulligan');
        await press('.mtg-sample__card:first-child .mtg-sample__choose');
        expect(
          await evaluate(`document.querySelectorAll('.mtg-sample__card[data-bottom="true"]').length`),
        ).toBe(1);
        await click('New hand');
        await click('Sample hand');
        await tools(true);
        await press('[data-history="undo"]');
        await press('[data-history="redo"]');
        await disclosure('.mtg-savebar__disclosure', true);
        await type('#mtg-deck-name', 'Journey deck');
        await click('Save as a new deck');
        await waitFor(`document.querySelector('.mtg-savebar').textContent.includes('Journey deck')`);
        await type('#mtg-deck-name', 'Journey renamed');
        await click('Save changes');
        expect(await evaluate(`document.querySelector('h1').textContent`)).toBe('Journey renamed');
        await click('Save as a new deck');
        expect(await evaluate(`document.querySelector('.mtg-savebar').textContent`)).toContain(
          'Another saved deck is already called',
        );
        await type('#mtg-deck-name', 'Journey fork');
        await click('Save as a new deck');
        await press(named('Open Journey renamed'));
        await press(named('Delete Journey fork'));
        expect(await evaluate(`document.querySelector(${JSON.stringify(named('Open Journey fork'))})`)).toBe(
          null,
        );
        await press(named('Save Journey renamed to a file'));
        expect(await evaluate(`document.querySelector('.mtg-savebar').textContent`)).toContain(
          'Asked the browser for a file',
        );
        await click('Import / Export');
        const list = await evaluate<string>(`document.querySelector('#mtg-deck-text').value`);
        expect(list).toContain('Saltshrine Acolyte');
        await type('#mtg-deck-text', '1 no-such-card-journey');
        await click('Load this list');
        expect(await evaluate(`document.querySelector('.mtg-savebar').textContent`)).toContain(
          'no-such-card-journey',
        );
        await click('Show the deck on screen');
        expect(await evaluate(`document.querySelector('#mtg-deck-text').value`)).toBe(list);
        await type('#mtg-deck-text', list);
        await click('Load this list');
        expect(await evaluate(`document.querySelector('.mtg-savebar').textContent`)).toContain(
          'from the list. It is not saved yet.',
        );
        await click('Save this to a file');
        expect(await evaluate(`document.querySelector('.mtg-savebar__files').textContent`)).toContain(
          'Asked the browser for a file',
        );
        await click('Import / Export');
        await press(named('Open Journey renamed'));
        await disclosure('.mtg-savebar__disclosure', false);
        await click('Clear the deck');
        expect(
          await evaluate(`document.querySelector('[data-pane="deck"] .mtg-deck__pane-note').textContent`),
        ).toContain('0 creatures');
        await press('[data-history="undo"]');
        await tools(false);
        await click('All decks');
        await press(named('Open Journey renamed'));
        await waitFor(`document.querySelector('h1')?.textContent === 'Journey renamed'`);
        await chrome.client.call('Page.reload', {}, sessionId);
        await waitFor(`document.querySelector('h1')?.textContent === 'Journey renamed'`);
        expect(
          await evaluate(`document.querySelector('[data-pane="deck"] .mtg-deck__pane-note').textContent`),
        ).toContain('60 of 60');
        await tools(true);
        await disclosure('.mtg-savebar__disclosure', false);
        await tools(false);
        await press(named('Play this deck'));
        await waitFor(`document.body.textContent.includes('Roll for first')`);
        expect(await evaluate(`document.querySelector('[data-builder="constructed"]') === null`)).toBe(true);
      } finally {
        if (targetId && sessionId) await cleanupTarget(chrome.client, targetId, sessionId);
        await shutdownChrome(chrome);
        await rm(directory, { recursive: true, force: true });
        await rm(profile, { recursive: true, force: true });
      }
    },
    120_000,
  );
}
