import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect } from 'vitest';
import { browserIt, cleanupTarget, launchChrome, measurePage, shutdownChrome } from '../support/chrome';
import { livePage } from '../support/live-page';

const ENTRY = fileURLToPath(new URL('./stack-hold-entry.ts', import.meta.url));
const ZONES = fileURLToPath(new URL('./zone-browser-entry.ts', import.meta.url));
const COMBAT = fileURLToPath(new URL('./pass-combat-marks-entry.ts', import.meta.url));

browserIt(
  'keeps tapped attackers gold rings whole at both ends of the landscape combat row',
  async () => {
    const directory = await mkdtemp(join(tmpdir(), 'mtg-attacker-rings-'));
    const chrome = await launchChrome(join(directory, 'chrome'));
    try {
      for (const [which, count] of [
        ['attack', 2],
        ['edge-attack', 12],
      ] as const) {
        const file = join(directory, `${which}.html`);
        await writeFile(
          file,
          (await livePage(COMBAT, 'Attacker rings'))
            .replace('initial-scale=1', 'initial-scale=1, viewport-fit=cover')
            .replace(
              '<div id="root"></div>',
              `<div id="root"></div><script>window.mtgCase=${JSON.stringify(which)};</script>`,
            ),
        );
        for (const [left, right] of [
          [59, 0],
          [0, 59],
        ] as const) {
          const result = await measurePage(
            chrome.client,
            file,
            852,
            393,
            `(async () => {
              const frame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
              const faces = [...document.querySelectorAll('[data-seat="you"] .mtg-board__spells .mtg-card[data-interactive="true"]')];
              for (const face of faces) { face.click(); await frame(); }
              const entries = [...document.querySelectorAll('.mtg-combat__entry[data-state="staged"]')];
              const confirm = document.querySelector('.mtg-combat__button[data-kind="confirm"]');
              const confirmBox = confirm.getBoundingClientRect();
              const confirmHits = [.1,.5,.9].flatMap(x => [.1,.5,.9].map(y => confirm.contains(document.elementFromPoint(confirmBox.left + confirmBox.width * x, confirmBox.top + confirmBox.height * y))));
              const clipped = [];
              for (const [index, entry] of entries.entries()) {
                entry.scrollIntoView({block:'nearest', inline:'center'}); await frame();
                const box = entry.getBoundingClientRect(), style = getComputedStyle(entry);
                const ring = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
                if (style.outlineStyle === 'none' || parseFloat(style.outlineWidth) <= 0 || ring <= 0) clipped.push(index + ':missing');
                if (box.left - ring < 59 || box.right + ring > innerWidth - 59) clipped.push(index + ':camera');
                for (let parent = entry.parentElement; parent; parent = parent.parentElement) {
                  const css = getComputedStyle(parent), bounds = parent.getBoundingClientRect();
                  if (css.overflowX !== 'visible' && (box.left - ring < bounds.left - .5 || box.right + ring > bounds.right + .5)) clipped.push(index + ':' + parent.className + ':inline');
                  if (css.overflowY !== 'visible' && (box.top - ring < bounds.top - .5 || box.bottom + ring > bounds.bottom + .5)) clipped.push(index + ':' + parent.className + ':block');
                }
              }
              const scrolls = document.querySelector('.mtg-combat__strip').scrollWidth > document.querySelector('.mtg-combat__strip').clientWidth;
              for (const entry of entries.reverse()) { entry.querySelector('.mtg-card').click(); await frame(); }
              return { eligible: faces.length, staged: entries.length, confirmHits, clipped, scrolls, cleared: !document.querySelector('.mtg-combat__entry[data-state="staged"]') };
            })()`,
            'staged attacker rings',
            '[data-seat="you"] .mtg-slot[data-slot="play"] > .mtg-card',
            true,
            { mobile: true, pointer: 'coarse', safeArea: { top: 0, right, bottom: 21, left } },
          );
          expect(result, `${which}, camera ${left}/${right}`).toEqual({
            eligible: count,
            staged: count,
            confirmHits: Array.from({ length: 9 }, () => true),
            clipped: [],
            scrolls: count === 12,
            cleared: true,
          });
        }
      }
    } finally {
      await shutdownChrome(chrome);
      await rm(directory, { recursive: true, force: true });
    }
  },
  120_000,
);

browserIt(
  'keeps active-panel and selected-card rings inside landscape camera gutters',
  async () => {
    const directory = await mkdtemp(join(tmpdir(), 'mtg-landscape-rings-'));
    const file = join(directory, 'combat.html');
    await writeFile(
      file,
      (await livePage(COMBAT, 'Combat selection'))
        .replace('initial-scale=1', 'initial-scale=1, viewport-fit=cover')
        .replace('<div id="root"></div>', '<div id="root"></div><script>window.mtgCase="attack";</script>'),
    );
    const chrome = await launchChrome(join(directory, 'chrome'));
    try {
      for (const [width, height, top, right, bottom, left] of [
        [844, 390, 47, 0, 34, 0],
        [844, 390, 0, 47, 34, 0],
        [844, 390, 0, 0, 34, 47],
        [852, 393, 0, 59, 21, 59],
      ] as const) {
        const camera = Math.max(top, right, left);
        const result = await measurePage(
          chrome.client,
          file,
          width,
          height,
          `(async () => {
            const frame = () => new Promise(requestAnimationFrame);
            const cards = [...document.querySelectorAll('[data-seat="you"] .mtg-slot[data-slot="play"] > .mtg-card')];
            const unselected = cards.every(card => card.dataset.selected !== 'true');
            for (const card of cards) card.dataset.selected = 'true';
            await frame();
            const selected = [...document.querySelectorAll('[data-seat="you"] .mtg-card[data-selected="true"]')];
            const clipped = [];
            for (const card of selected) {
              const box = card.getBoundingClientRect();
              const style = getComputedStyle(card);
              const ring = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
              if (box.left - ring < ${camera} || box.right + ring > innerWidth - ${camera}) clipped.push('camera');
              for (let parent = card.parentElement; parent; parent = parent.parentElement) {
                const clip = getComputedStyle(parent);
                const bounds = parent.getBoundingClientRect();
                if (clip.overflowX !== 'visible' && (box.left - ring < bounds.left - .5 || box.right + ring > bounds.right + .5)) clipped.push(parent.className + ':inline');
                if (clip.overflowY !== 'visible' && (box.top - ring < bounds.top - .5 || box.bottom + ring > bounds.bottom + .5)) clipped.push(parent.className + ':block');
              }
            }
            const active = document.querySelector('.mtg-board__side[data-active="true"]');
            const panel = active.getBoundingClientRect();
            const panelStyle = getComputedStyle(active);
            const outline = panelStyle.outlineStyle === 'none' ? 0 : parseFloat(panelStyle.outlineWidth);
            const spread = parseFloat(panelStyle.boxShadow.match(/-?[\\d.]+px/g)?.at(-1) ?? '0');
            const overlay = getComputedStyle(active, '::after');
            const border = overlay.content === 'none' ? 0 : parseFloat(overlay.borderRightWidth);
            const extent = Math.max(0, outline > 0 ? outline + parseFloat(panelStyle.outlineOffset) : 0, spread);
            const panelFits = Math.max(outline, spread, border) > 0 && panel.left - extent >= ${camera} && panel.right + extent <= innerWidth - ${camera};
            for (const card of cards) card.dataset.selected = 'false';
            return { unselected, selected: selected.length, clipped, panelFits, cleared: !document.querySelector('[data-seat="you"] .mtg-card[data-selected="true"]') };
          })()`,
          'combat selection rings',
          '[data-seat="you"] .mtg-slot[data-slot="play"] > .mtg-card',
          true,
          { mobile: true, pointer: 'coarse', safeArea: { top, right, bottom, left } },
        );
        expect(result, `${width}×${height}, insets ${top}/${right}/${bottom}/${left}`).toEqual({
          unselected: true,
          selected: 2,
          clipped: [],
          panelFits: true,
          cleared: true,
        });
      }
    } finally {
      await shutdownChrome(chrome);
      await rm(directory, { recursive: true, force: true });
    }
  },
  120_000,
);

browserIt(
  'keeps graveyard and exile dialogs and Close inside camera-safe sides',
  async () => {
    const directory = await mkdtemp(join(tmpdir(), 'mtg-zone-safe-area-'));
    const file = join(directory, 'zones.html');
    await writeFile(
      file,
      (await livePage(ZONES, 'Zone safe areas')).replace(
        'initial-scale=1',
        'initial-scale=1, viewport-fit=cover',
      ),
    );
    const chrome = await launchChrome(join(directory, 'chrome'));
    try {
      for (const [width, height, top, right, bottom, left] of [
        [844, 390, 47, 0, 34, 0],
        [844, 390, 0, 47, 34, 0],
        [852, 393, 0, 59, 21, 59],
        [390, 844, 47, 0, 34, 0],
        [1024, 768, 0, 0, 0, 0],
        [1440, 900, 0, 0, 0, 0],
      ] as const) {
        const camera = width > height ? Math.max(top, right, left) : 0;
        const result = await measurePage(
          chrome.client,
          file,
          width,
          height,
          `(async () => {
            const frame = () => new Promise(requestAnimationFrame);
            const results = [];
            for (const zone of ['graveyard', 'exile']) {
              const head = document.querySelector('[data-zone="' + zone + '"] .mtg-browser__head');
              head.click(); await frame(); await frame();
              const dialog = document.querySelector('dialog[open]');
              const box = dialog.getBoundingClientRect();
              const close = dialog.querySelector('.mtg-zone-dialog__head button');
              const control = close.getBoundingClientRect();
              const face = dialog.querySelector('.mtg-card[data-size="full"]');
              const preview = face.getBoundingClientRect();
              const art = face.querySelector('[data-region="art"]').getBoundingClientRect();
              const rules = face.querySelector('[data-region="rules"]');
              const font = parseFloat(getComputedStyle(rules).fontSize);
              const hit = [.1, .5, .9].every(x => [.1, .5, .9].every(y => close.contains(document.elementFromPoint(control.x + control.width*x, control.y + control.height*y))));
              results.push({
                zone,
                safe: box.left >= ${Math.max(camera, left)} && box.right <= innerWidth - ${Math.max(camera, right)},
                closeFits: control.left >= box.left && control.right <= box.right && control.top >= box.top && control.bottom <= box.bottom && control.width >= 44 && control.height >= 44 && hit,
                previewFits: preview.width > 0 && preview.height > 0 && preview.left >= box.left && preview.right <= box.right && preview.top >= box.top && preview.bottom <= box.bottom,
                cardProportions: Math.abs(preview.width / preview.height - 63 / 88) < .01,
                artProportions: Math.abs(art.width / art.height - 578 / 380) < .01,
                readableRules: font >= preview.width * .04,
              });
              close.click(); await frame();
              results[results.length - 1].closed = !document.querySelector('dialog[open]');
            }
            return { results };
          })()`,
          'zone dialog safe areas',
          '.mtg-browser__head',
          true,
          { mobile: true, pointer: 'coarse', safeArea: { top, right, bottom, left } },
        );
        expect(result, `${width}×${height}, insets ${top}/${right}/${bottom}/${left}`).toEqual({
          results: ['graveyard', 'exile'].map((zone) => ({
            zone,
            safe: true,
            closeFits: true,
            previewFits: true,
            cardProportions: true,
            artProportions: true,
            readableRules: true,
            closed: true,
          })),
        });
      }
    } finally {
      await shutdownChrome(chrome);
      await rm(directory, { recursive: true, force: true });
    }
  },
  120_000,
);

browserIt(
  'opens the Game exit and touch graveyard without clipping Continue',
  async () => {
    const directory = await mkdtemp(join(tmpdir(), 'mtg-phone-navigation-'));
    try {
      const file = join(directory, 'table.html');
      await writeFile(file, await livePage(ENTRY, 'Phone navigation'));
      const chrome = await launchChrome(join(directory, 'chrome'));
      try {
        for (const [width, height] of [
          [844, 390],
          [390, 844],
          [1024, 768],
        ] as const) {
          const target = await chrome.client.call('Target.createTarget', { url: 'about:blank' });
          const targetId = String(target['targetId']);
          const attached = await chrome.client.call('Target.attachToTarget', { targetId, flatten: true });
          const id = String(attached['sessionId']);
          try {
            await chrome.client.call(
              'Emulation.setDeviceMetricsOverride',
              { width, height, mobile: true, deviceScaleFactor: 1 },
              id,
            );
            await chrome.client.call('Emulation.setTouchEmulationEnabled', { enabled: true }, id);
            await chrome.client.call(
              'Page.navigate',
              { url: `${pathToFileURL(file).href}?table=kernel&beat=combat&polish=true` },
              id,
            );
            const result = await chrome.client.call(
              'Runtime.evaluate',
              {
                expression: `(async () => {
              const frame = () => new Promise(requestAnimationFrame);
              const wait = async (find) => {
                const deadline = Date.now() + 5000;
                while (!find() && Date.now() < deadline) await frame();
                const node = find();
                if (!node) throw new Error('Control did not appear');
                return node;
              };
              const named = (name) => [...document.querySelectorAll('button, a')].find(node => (node.getAttribute('aria-label') ?? node.textContent).trim() === name);
              const hit = (node) => {
                const box = node.getBoundingClientRect();
                return box.width >= 40 && box.height >= 40 && node.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
              };
              const details = await wait(() => named('Game details'));
              if (details.getAttribute('aria-expanded') !== 'true') details.click();
              await frame(); await frame();
              const button = await wait(() => document.querySelector('.mtg-priority button[data-continue]'));
              const bounds = button.getBoundingClientRect();
              const range = document.createRange(); range.selectNodeContents(button);
              const ink = range.getBoundingClientRect();
              const continueFits = ink.left >= bounds.left && ink.right <= bounds.right && hit(button);
              const graveyard = await wait(() => [...document.querySelectorAll('button')].find(node => node.getAttribute('aria-label')?.includes('graveyard, 3 cards')));
              graveyard.click(); await frame(); await frame();
              const dialog = await wait(() => document.querySelector('dialog[open]'));
              const rows = dialog.querySelectorAll('.mtg-browser__card');
              rows[1].click(); await frame();
              const selectedName = rows[1].getAttribute('aria-label');
              const selected = dialog.querySelector('.mtg-card[data-size="full"]')?.getAttribute('aria-label') === selectedName;
              const box = dialog.getBoundingClientRect();
              const dialogFits = box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight;
              const close = named('Close'); const closeHit = hit(close); close.click(); await frame();
              const closed = !document.querySelector('dialog[open]');
              const game = await wait(() => named('Game menu'));
              const menuHit = hit(game); game.click(); await frame(); await frame();
              const exit = await wait(() => named('Exit game'));
              const exitHit = hit(exit); exit.click(); await frame(); await frame();
              return { continueFits, selected, dialogFits, closeHit, closed, menuHit, exitHit, exited: document.body.textContent.includes('Returned to main') };
            })()`,
                returnByValue: true,
                awaitPromise: true,
              },
              id,
            );
            expect(result['exceptionDetails']).toBeUndefined();
            expect(result['result'], `${width}×${height}`).toMatchObject({
              value: {
                continueFits: true,
                selected: true,
                dialogFits: true,
                closeHit: true,
                closed: true,
                menuHit: true,
                exitHit: true,
                exited: true,
              },
            });
          } finally {
            await cleanupTarget(chrome.client, targetId, id);
          }
        }
      } finally {
        await shutdownChrome(chrome);
      }
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  },
  90_000,
);
