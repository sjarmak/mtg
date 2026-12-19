// @vitest-environment node
/**
 * Full miniature cards reserve one row, with the top control always reachable.
 *
 * Measured before/after at twelve permanents/side (CSS px):
 * viewport       | old text strip | thumbnail strip | thumbnail / Resolve
 * 1440x900       | 32             | 113             | 80 / 87.5x28.8
 * 844x390 touch  | 54             | 74              | 56 / 87.5x44
 * 667x375 touch  | 54             | 74              | 56 / 87.5x44
 * 390x844 touch  | 54             | 98              | 80 / 87.5x44
 *
 * Desktop reading-size follow-up, same crowded fixture (before → after):
 * 1440x900: face 80 → 180px, seam 113 → 213px.
 * 1024x768: face 80 → 153.6px, seam 113 → 186.6px.
 * Touch faces remain 56px in short landscape and 80px in portrait.
 *
 * Combat clipping repair, ability source beside three attackers (CSS px):
 * viewport       | source before → after | combat band (unchanged)
 * 1440x900       | 180 → 107.4           | 148.4
 * 1024x768       | 153.6 → 83.6          | 124.6
 * 1440x500       | 128 → 50              | 91
 * 844x390 touch  | 56 → 46.5             | 72.5
 * 390x844 touch  | 80 → 65               | 91
 * The source must fit every clipping ancestor, not just avoid other cards.
 * Combat uses four permanents/side; ordinary stacks retain twelve/side.
 *
 * The old strip reserved no desktop space and could not hold a card. Empty
 * stacks still render nothing. Five and eight entries have identical heights;
 * entries scroll while only Resolve stays pinned. In emblem mode the callback
 * removes one UI fixture entry, not an engine-generated trigger. Card-only mode
 * still plays through the real kernel. Top/bottom emblems add no height:
 * viewport       | card-only before | mixed after | older sources fully reachable
 * 1440x900       | 113              | 113         | yes
 * 844x390 touch  | 74               | 74          | yes, either 59px side inset
 * 390x844 touch  | 98               | 98          | no with whole-entry pin; yes now
 * All source target numbers must also fit: at 844x390 with 59px side and 21px
 * bottom insets, seven reticle pills occupied 119.8px on a 63.5px tapped slot.
 * Compact numbered marks fit inside its art window without covering P/T or cost.
 *
 * Shared reading-size update, outside combat (face height, CSS px):
 * 1440x900: 180 → 225; 1024x768: 153.6 → 192;
 * 844x390 touch: 56 → 109.2; 390x844 touch: 80 → 211.
 * A 236px portrait face clipped four target badges on the crowded board;
 * reserving a quarter of the viewport leaves those badges fully visible.
 * At 390x844, each deep-stack entry now fits the 215.5px scrollport instead
 * of spanning 257px: metadata shrinks while the complete 151x211 face remains.
 * Combat retains the bounded sizes above so attackers keep their space.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect } from 'vitest';
import { browserIt, launchChrome, shutdownChrome } from '../support/chrome';
import { livePage } from '../support/live-page';

const ENTRY = fileURLToPath(new URL('./stack-thumbnails-entry.ts', import.meta.url));
const MEASURE = `(() => {
  const seam = document.querySelector('.mtg-stack-seam');
  const box = seam?.getBoundingClientRect();
  const button = document.querySelector('.mtg-stack__resolve');
  const b = button?.getBoundingClientRect();
  const hit = b && document.elementFromPoint(b.x+b.width/2, b.y+b.height/2);
  // Board faces can extend beyond their scrolling well's layout box. Count
  // only painted overlap, as stack-seam.browser.test.ts does for its ink check.
  const overlaps = [...document.querySelectorAll('.mtg-slot > .mtg-card, .mtg-phase-bar')].filter(e => {
    let {left,right,top,bottom} = e.getBoundingClientRect();
    for(let n=e.parentElement;n;n=n.parentElement){
      const style=getComputedStyle(n), clip=n.getBoundingClientRect();
      if(style.overflowX!=='visible'){left=Math.max(left,clip.left);right=Math.min(right,clip.right);}
      if(style.overflowY!=='visible'){top=Math.max(top,clip.top);bottom=Math.min(bottom,clip.bottom);}
    }
    return box && right>left && bottom>top && Math.min(box.right,right)>Math.max(box.left,left)+1 && Math.min(box.bottom,bottom)>Math.max(box.top,top)+1;
  });
  const targetMarks = [...document.querySelectorAll('.mtg-slot__marks > [data-mark^="targeted-"]')];
  const emblem = document.querySelector('.mtg-stack__emblem');
  const e = emblem?.getBoundingClientRect();
  const emblemHit = e && document.elementFromPoint(e.x+e.width/2,e.y+e.height/2);
  const intersects = (a,b) => Math.min(a.right,b.right) - Math.max(a.left,b.left) > 0.5 && Math.min(a.bottom,b.bottom) - Math.max(a.top,b.top) > 0.5;
  const board = document.querySelector('.mtg-board').getBoundingClientRect();
  const disclosuresClear = [...document.querySelectorAll('.mtg-rail__head > button')].every(button => {
    const r = button.getBoundingClientRect();
    const rail = button.closest('.mtg-board__rail').getBoundingClientRect();
    return r.width === 0 || (r.left >= rail.left && r.right <= rail.right && r.top >= board.top && r.bottom <= board.bottom);
  });
  const targetCollisions = targetMarks.filter(mark => {
    const r = mark.getBoundingClientRect();
    return [...mark.closest('.mtg-slot').querySelectorAll('.mtg-card__name, .mtg-card__stats, .mtg-card__corner, .mtg-slot__marks > [data-mark^="targeted-"]')].some(e => {
      if (e === mark) return false;
      return intersects(r, e.getBoundingClientRect());
    });
  });
  const gutters = [...document.querySelectorAll('.mtg-slot__marks[data-target-gutter]')];
  const inGutter = targetMarks.filter(mark => gutters.includes(mark.parentElement));
  const blockedGutter = gutters.some(strip => {
    const box = strip.getBoundingClientRect();
    return strip.scrollWidth > strip.clientWidth ||
      [...document.querySelectorAll('.mtg-slot > .mtg-card, .mtg-slot__status, .mtg-combat__entry')]
        .some(node => intersects(box, node.getBoundingClientRect()));
  });
  const inside = (r,b) => r.width > 0 && r.height > 0 && r.left >= b.left - 0.125 && r.right <= b.right + 0.125 && r.top >= b.top - 0.125 && r.bottom <= b.bottom + 0.125;
  const print = gutters.map(strip => {
    const face = strip.parentElement.querySelector('.mtg-card');
    const art = face.querySelector('.mtg-art').getBoundingClientRect();
    const stats = face.querySelector('.mtg-card__pt').getBoundingClientRect();
    const pips = [...face.querySelectorAll('.mtg-card__corner .mtg-pip')].map(pip => pip.getBoundingClientRect());
    return { pips: pips.length, readable: inside(stats, art) && pips.every(pip => inside(pip, art) && !intersects(pip, stats)) };
  });
  const clippedTargets = targetMarks.filter(mark => {
    const r = mark.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return true;
    const region = inGutter.includes(mark) ? mark.parentElement : mark.closest('.mtg-slot').querySelector('.mtg-art');
    const bounds = region.getBoundingClientRect();
    if (r.left < bounds.left - 1 || r.right > bounds.right + 1 || r.top < bounds.top - 1 || r.bottom > bounds.bottom + 1) return true;
    for (let node = mark.parentElement; node; node = node.parentElement) {
      const s = getComputedStyle(node), b = node.getBoundingClientRect();
      if (s.overflowX !== 'visible' && (r.left < b.left - 1 || r.right > b.right + 1)) return true;
      if (s.overflowY !== 'visible' && (r.top < b.top - 1 || r.bottom > b.bottom + 1)) return true;
    }
    return r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight;
  });
  const clippedFaces = [...document.querySelectorAll('.mtg-stack__thumb > .mtg-card')].filter(face => {
    const r = face.getBoundingClientRect();
    if (r.height <= 0 || r.top < 0 || r.bottom > innerHeight) return true;
    for (let node = face.parentElement; node; node = node.parentElement) {
      const s = getComputedStyle(node), b = node.getBoundingClientRect();
      if (s.overflowY !== 'visible' && (r.top < b.top - 0.5 || r.bottom > b.bottom + 0.5)) return true;
    }
    return false;
  }).map(face => face.querySelector('.mtg-card__name')?.textContent);
  return {
    count: document.querySelectorAll('.mtg-stack__entry').length,
    faces: document.querySelectorAll('.mtg-stack__thumb > .mtg-card[data-size="full"]').length,
    faceHeight: document.querySelector('.mtg-stack__thumb')?.getBoundingClientRect().height,
    besideBattlefield: box && [...document.querySelectorAll('.mtg-board__side > .mtg-zone[data-tone="sunken"]')].every(zone => box.right <= zone.getBoundingClientRect().left + 1),
    source: document.querySelector('[data-ability="true"] .mtg-card__name')?.textContent,
    target: document.querySelector('.mtg-stack__target')?.textContent,
    height: box?.height ?? 0, overlaps: overlaps.length,
    scroll: [document.documentElement.scrollWidth, document.documentElement.scrollHeight],
    resolve: b ? [b.x,b.y,b.width,b.height] : null,
    reachable: !!button && (hit === button || button.contains(hit)),
    disclosuresClear,
    metadataClear: !b || [...document.querySelectorAll('.mtg-stack__meta')].every(meta => {
      let {left,right,top,bottom} = meta.getBoundingClientRect();
      for(let node=meta.parentElement;node;node=node.parentElement){
        const style=getComputedStyle(node), clip=node.getBoundingClientRect();
        if(style.overflowX!=='visible'){left=Math.max(left,clip.left);right=Math.min(right,clip.right);}
        if(style.overflowY!=='visible'){top=Math.max(top,clip.top);bottom=Math.min(bottom,clip.bottom);}
      }
      return !intersects(b, {left,right,top,bottom});
    }),
    emblemCount: document.querySelectorAll('[data-emblem]').length,
    emblemControls: document.querySelectorAll('[data-emblem] [data-inspect-card], [data-emblem][data-permanent-key]').length,
    emblemReachable: !!emblem && (emblemHit === emblem || emblem.contains(emblemHit)),
    targetMarks: targetMarks.map(mark => mark.querySelector('.mtg-mark__badge')?.textContent),
    gutterMarks: inGutter.length,
    blockedGutter,
    print,
    scrollingGutters: gutters.filter(strip => strip.scrollHeight > strip.clientHeight).length,
    gutterTabStops: gutters.filter(strip => strip.getAttribute('tabindex') === '0').length,
    clippedTargets: clippedTargets.map(mark => mark.getAttribute('aria-label')),
    targetCollisions: targetCollisions.map(mark => mark.getAttribute('aria-label')),
    clippedFaces,
    combatants: document.querySelectorAll('.mtg-combat__entry').length,
  };
})()`;

browserIt(
  'keeps deep-stack cards and the top Resolve reachable on desktop and touch',
  async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mtg-stack-thumbnails-'));
    const file = join(dir, 'index.html');
    await writeFile(file, await livePage(ENTRY, 'Stack thumbnails'));
    const chrome = await launchChrome(join(dir, 'chrome'));
    try {
      for (const [width, height, touch, left, right, bottom] of [
        [1440, 900, false, 0, 0, 0],
        [1024, 768, false, 0, 0, 0],
        [1024, 768, true, 0, 0, 0],
        [1280, 600, false, 0, 0, 0],
        [1440, 500, false, 0, 0, 0],
        [844, 390, true, 59, 0, 21],
        [844, 390, true, 0, 59, 21],
        [667, 375, true, 0, 0, 0],
        [390, 844, true, 0, 0, 0],
      ] as const) {
        const target = await chrome.client.call('Target.createTarget', { url: 'about:blank' });
        const targetId = String(target['targetId']);
        const attached = await chrome.client.call('Target.attachToTarget', { targetId, flatten: true });
        const session = String(attached['sessionId']);
        const evaluate = async (expression: string): Promise<unknown> => {
          const result = await chrome.client.call(
            'Runtime.evaluate',
            {
              expression,
              returnByValue: true,
              awaitPromise: true,
            },
            session,
            15_000,
          );
          expect(result['exceptionDetails']).toBeUndefined();
          return (result['result'] as { readonly value: unknown }).value;
        };
        await chrome.client.call('Page.enable', {}, session);
        await chrome.client.call(
          'Page.addScriptToEvaluateOnNewDocument',
          {
            source: `localStorage.setItem('mtg.play.ask-column','shut');localStorage.setItem('mtg.play.side-panel','shut');localStorage.setItem('mtg.play.hand','${width === 390 ? 'shut' : 'open'}');`,
          },
          session,
        );
        await chrome.client.call(
          'Emulation.setDeviceMetricsOverride',
          { width, height, mobile: touch, deviceScaleFactor: 1 },
          session,
        );
        await chrome.client.call(
          'Emulation.setEmulatedMedia',
          {
            features: [
              { name: 'pointer', value: touch ? 'coarse' : 'fine' },
              { name: 'prefers-reduced-motion', value: 'reduce' },
            ],
          },
          session,
        );
        await chrome.client.call(
          'Emulation.setSafeAreaInsetsOverride',
          {
            insets: {
              left,
              right,
              top: 0,
              bottom,
              leftMax: left,
              rightMax: right,
              topMax: 0,
              bottomMax: bottom,
            },
          },
          session,
        );
        if (touch) await chrome.client.call('Emulation.setTouchEmulationEnabled', { enabled: true }, session);
        const variants = ['', 'top', 'bottom', 'combat'];
        if (width === 844 || width === 667) variants.push('wide-cost', 'deep-targets');
        for (const variant of variants) {
          const target = variant === 'wide-cost' || variant === 'deep-targets' ? variant : '';
          const combat = variant === 'combat' || target !== '';
          const emblem = variant === 'top' || variant === 'bottom' ? variant : '';
          let rowHeight = 0;
          const depths = target === 'deep-targets' ? [5, 12, 40] : [combat ? 1 : 0, 5, 8];
          for (const depth of depths) {
            await chrome.client.call(
              'Page.navigate',
              {
                url: `${pathToFileURL(file).href}?depth=${String(depth)}&crowding=${combat ? '4' : '12'}${combat ? '&combat' : ''}${emblem === '' ? '' : `&emblem=${emblem}`}${target === '' ? '' : `&target=${target}`}`,
              },
              session,
            );
            await evaluate(`new Promise((resolve,reject)=>{const end=Date.now()+10000;const check=()=>{
          if(document.querySelector('.mtg-play') && document.querySelectorAll('.mtg-stack__entry').length===${String(depth)})return requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
          if(Date.now()>end)return reject(Error('stack never mounted'));requestAnimationFrame(check);
        };check()})`);
            const measured = (await evaluate(MEASURE)) as {
              readonly height: number;
              readonly overlaps: number;
              readonly count: number;
              readonly faces: number;
              readonly faceHeight?: number;
              readonly besideBattlefield?: boolean;
              readonly source?: string;
              readonly target?: string;
              readonly scroll: readonly number[];
              readonly reachable: boolean;
              readonly disclosuresClear: boolean;
              readonly metadataClear: boolean;
              readonly emblemCount: number;
              readonly emblemControls: number;
              readonly emblemReachable: boolean;
              readonly resolve: readonly [number, number, number, number] | null;
              readonly targetMarks: readonly string[];
              readonly gutterMarks: number;
              readonly blockedGutter: boolean;
              readonly print: readonly { readonly pips: number; readonly readable: boolean }[];
              readonly scrollingGutters: number;
              readonly gutterTabStops: number;
              readonly clippedTargets: readonly string[];
              readonly targetCollisions: readonly string[];
              readonly clippedFaces: readonly string[];
              readonly combatants: number;
            };
            expect(
              measured.clippedFaces,
              `${String(width)}x${String(height)} ${variant} depth ${String(depth)}: full stack silhouettes must fit`,
            ).toEqual([]);
            if (combat) expect(measured.combatants).toBeGreaterThan(1);
            expect(measured.scroll).toEqual([width, height]);
            expect(
              measured.overlaps,
              `${String(width)}x${String(height)} ${variant} depth ${String(depth)}: stack must clear the battlefield`,
            ).toBe(0);
            expect(measured.faces).toBe(depth - (emblem !== '' && depth > 0 ? 1 : 0));
            expect(measured.emblemCount).toBe(emblem !== '' && depth > 0 ? 1 : 0);
            expect(measured.emblemControls).toBe(0);
            expect(
              measured.targetCollisions,
              `${String(width)}x${String(height)} ${variant} depth ${String(depth)} insets ${String(left)}/${String(right)}/${String(bottom)}: target badges must clear card name, cost, P/T and each other`,
            ).toEqual([]);
            expect(measured.targetMarks).toEqual(
              Array.from({ length: Math.max(0, depth - 1) }, (_, i) =>
                String(i + (emblem === 'top' ? 2 : 1)),
              ),
            );
            const targetCase = `${String(width)}x${String(height)} ${variant} depth ${String(depth)} insets ${String(left)}/${String(right)}/${String(bottom)}`;
            if (depth < 40)
              expect(measured.clippedTargets, `${targetCase}: badges must fit without clipping`).toEqual([]);
            if (target === '') expect(measured.gutterMarks, targetCase).toBe(0);
            // Overflow, not stack depth, decides whether the marks need a gutter.
            // A narrower hand leaves taller art at 667x375: eleven marks fit there.
            else if (depth >= 8) expect([0, depth - 1], targetCase).toContain(measured.gutterMarks);
            expect(
              measured.blockedGutter,
              `${targetCase}: gutter must fit without covering cards or status`,
            ).toBe(false);
            if (measured.gutterMarks > 0) {
              expect(measured.print, `${targetCase}: every mana pip and P/T must be visible`).toEqual([
                { pips: target === 'wide-cost' ? 6 : 1, readable: true },
              ]);
            }
            expect(measured.scrollingGutters, targetCase).toBe(depth === 40 ? 1 : 0);
            expect(measured.gutterTabStops, targetCase).toBe(measured.scrollingGutters);
            if (depth === 40) {
              const start = (await evaluate(`(async () => {
                const gutter = document.querySelector('[data-target-gutter]');
                gutter.focus({preventScroll: true});
                await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
                const box = gutter.getBoundingClientRect();
                const style = getComputedStyle(gutter);
                const outset = Math.max(0, parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset));
                const ring = {left: box.left - outset, right: box.right + outset,
                  top: box.top - outset, bottom: box.bottom + outset};
                const status = gutter.parentElement.querySelector('.mtg-slot__status').getBoundingClientRect();
                return { focused: document.activeElement === gutter && gutter.scrollTop === 0,
                  visible: gutter.matches(':focus-visible') && parseFloat(style.outlineWidth) >= 2,
                  overlapsStatus: Math.min(ring.right, status.right) > Math.max(ring.left, status.left) &&
                    Math.min(ring.bottom, status.bottom) > Math.max(ring.top, status.top),
                  x: box.left + box.width / 2, y: box.bottom - 6 };
              })()`)) as {
                readonly focused: boolean;
                readonly visible: boolean;
                readonly overlapsStatus: boolean;
                readonly x: number;
                readonly y: number;
              };
              expect(start.focused, targetCase).toBe(true);
              expect(start.visible, targetCase).toBe(true);
              expect(start.overlapsStatus, `${targetCase}: gutter focus must clear damage`).toBe(false);
              for (const [type, distance] of [
                ['touchStart', 0],
                ['touchMove', 20],
                ['touchMove', 40],
                ['touchMove', 60],
                ['touchMove', 85],
                ['touchEnd', 0],
              ] as const) {
                await chrome.client.call(
                  'Input.dispatchTouchEvent',
                  { type, touchPoints: type === 'touchEnd' ? [] : [{ x: start.x, y: start.y - distance }] },
                  session,
                );
                await evaluate('new Promise(resolve=>requestAnimationFrame(resolve))');
              }
              expect(
                await evaluate(`new Promise((resolve,reject)=>{
                const gutter=document.querySelector('[data-target-gutter]'), end=Date.now()+5000;
                const check=()=>{
                  const last=gutter.lastElementChild.getBoundingClientRect(), box=gutter.getBoundingClientRect();
                  if(gutter.scrollTop>0 && last.bottom<=box.bottom+1 && last.top>=box.top-1)
                    return resolve(document.activeElement===gutter && window.scrollY===0);
                  if(Date.now()>end)return reject(Error('last target not reachable by swiping the gutter'));
                  requestAnimationFrame(check);
                };check();
              })`),
                targetCase,
              ).toBe(true);
              expect(
                await evaluate(`(() => {
                  const gutter = document.querySelector('[data-target-gutter]');
                  const box = gutter.getBoundingClientRect();
                  const inset = Math.max(0, -parseFloat(getComputedStyle(gutter).outlineOffset));
                  return [...gutter.querySelectorAll('.mtg-mark__badge')].every(badge => {
                    const range = document.createRange();
                    range.selectNodeContents(badge);
                    const text = range.getBoundingClientRect();
                    return text.left >= box.left + inset && text.right <= box.right - inset;
                  });
                })()`),
                `${targetCase}: focus ring must clear target digits after scrolling`,
              ).toBe(true);
            }
            expect(measured.disclosuresClear, targetCase).toBe(true);
            if (depth === 0) {
              expect(measured.height).toBe(0);
              continue;
            }
            if (!combat) {
              if (width > height && touch) {
                expect(
                  measured.besideBattlefield,
                  'landscape reading must not consume battlefield height',
                ).toBe(true);
              }
              expect(
                measured.faceHeight,
                'stack faces need reading room, not tiny art-only thumbnails',
              ).toBeGreaterThanOrEqual(
                width >= 900 && height >= 600
                  ? Math.min(300, height * 0.33)
                  : height <= 500
                    ? 96
                    : Math.min(200, height * 0.25),
              );
              expect(
                measured.faceHeight,
                'reading the stack must still leave room for both battlefields',
              ).toBeLessThanOrEqual(
                Math.min(
                  width >= 900 && height >= 600 ? 384 : 280,
                  measured.besideBattlefield ? height - 100 : height * 0.35,
                ),
              );
            }
            expect(measured.source).toBe(emblem === '' ? 'Ironclad Golem of the Distant Watch' : undefined);
            if (depth > 1) expect(measured.target).toContain('Ironclad Golem of the Distant Watch');
            expect(measured.reachable).toBe(true);
            expect(measured.metadataClear).toBe(true);
            if (emblem === 'top') expect(measured.emblemReachable).toBe(true);
            if (depth === 5) rowHeight = measured.height;
            else if (depth >= 8) {
              expect(measured.height).toBe(rowHeight);
              await evaluate(`document.querySelector('.mtg-stack').scrollLeft=10000`);
              await evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
              expect(await evaluate(`(${MEASURE}).reachable`)).toBe(true);
              if (emblem === 'bottom')
                expect(
                  await evaluate(`(${MEASURE}).emblemReachable`),
                  `${String(width)}x${String(height)} ${emblem} depth ${String(depth)} after scroll`,
                ).toBe(true);
              expect(
                await evaluate(`(async()=>{
                const list=document.querySelector('.mtg-stack');
                for(const entry of list.children){
                  entry.scrollIntoView({inline:'center',block:'nearest'});
                  await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
                  const r=entry.getBoundingClientRect(), b=list.getBoundingClientRect();
                  if(r.left<b.left-1 || r.right>b.right+1)return false;
                  const face=entry.querySelector('.mtg-stack__thumb,.mtg-stack__emblem'), f=face.getBoundingClientRect();
                  if(!face.contains(document.elementFromPoint(f.x+f.width/2,f.y+f.height/2)))return false;
                  const resolve=document.querySelector('.mtg-stack__resolve'), c=resolve.getBoundingClientRect();
                  if(!resolve.contains(document.elementFromPoint(c.x+c.width/2,c.y+c.height/2)))return false;
                }
                return true;
              })()`),
                `${String(width)}x${String(height)} ${emblem}: every older source and Resolve remain reachable`,
              ).toBe(true);
            }
            if (depth === 5 && touch) {
              if (measured.resolve === null) throw new Error('Missing top Resolve control');
              const [x, y, w, h] = measured.resolve;
              expect(w).toBeGreaterThanOrEqual(44);
              expect(h).toBeGreaterThanOrEqual(44);
              await chrome.client.call(
                'Input.dispatchTouchEvent',
                { type: 'touchStart', touchPoints: [{ x: x + w / 2, y: y + h / 2 }] },
                session,
              );
              await chrome.client.call(
                'Input.dispatchTouchEvent',
                { type: 'touchEnd', touchPoints: [] },
                session,
              );
              await evaluate(`new Promise((resolve,reject)=>{const end=Date.now()+5000;const c=()=>{
            if(document.querySelectorAll('.mtg-stack__entry').length===4)return resolve(true);
            if(Date.now()>end)return reject(Error('tap did not resolve exactly one item'));requestAnimationFrame(c);
          };c()})`);
            }
          }
        }
        await chrome.client.call('Target.closeTarget', { targetId });
      }
    } finally {
      await shutdownChrome(chrome);
      await rm(dir, { recursive: true, force: true });
    }
  },
  120_000,
);
