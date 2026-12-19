// @vitest-environment node
/**
 * Compact status badges stay upright and off the card's printed information.
 * Example display metadata stresses damage, gained abilities, counters and an
 * attached Equipment together; it is not a claim about a legal combat result.
 *
 * Exact composed 8d8a4f3705, before/after printed-information collisions:
 *                     4 per side       12 per side
 * 844x390             0 / 0            28 / 0
 * 844x320             9 / 0            16 / 0
 * After also covers both 59px notch orientations with a 21px home-bar inset,
 * plus 1024x768, 1280x800 and 1440x900. Status now occupies measured inline
 * layout space rather than an art overlay; target marks keep their anchors.
 * The 28-case matrix also covers noncombat equipped hosts on both sides at
 * twelve creatures, with pending and self-contained synthetic loaded art.
 * On c61e212205 the new noncombat 844x390 case has one 10px host/Equipment
 * overlap; removing the mobile tuck for marked hosts leaves zero. A separate
 * exact DCC PlayView replay measures two overlaps before and zero after at
 * 844x390 and 844x320, both notch orientations. No art/network dependency in
 * this regression. Labels include long named and signed counters.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { exampleCard, parseCard } from '@mtg/dsl';
import { scenario } from '@mtg/kernel';
import { expect } from 'vitest';
import { boardPosition } from '../../src/routes/play/position';
import { uiStyleSheet } from '../../src/styles/index';
import { browserIt, launchChrome, measurePage, shutdownChrome } from '../support/chrome';

const CREATURE = exampleCard('slc-thornhide-guardian');
const EQUIPMENT = parseCard({
  id: 'test-status-equipment',
  name: 'Equipment',
  kind: 'artifact',
  subtypes: ['Equipment'],
  manaCost: { generic: 2 },
  colors: [],
  rarity: 'common',
  effects: [],
  abilities: [],
  keywords: [],
  set: CREATURE.set,
});

async function page(count: number, loaded: boolean, resting: boolean): Promise<string> {
  // Self-contained illustration exercises loaded-art layout without local assets.
  const art = loaded
    ? {
        src: `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="240" height="180"><rect width="240" height="180" fill="#716482"/></svg>')}`,
        alt: 'Synthetic test illustration',
      }
    : null;
  const state = scenario({
    battlefield: [0, 1].flatMap((controller) =>
      Array.from({ length: count }, () => ({ card: CREATURE, controller: controller as 0 | 1 })),
    ),
  }).state;
  const position = boardPosition(state, 0, ['You', 'Bot']);
  const decorated = (side: typeof position.you) => ({
    ...side,
    battlefield: {
      ...side.battlefield,
      permanents: side.battlefield.permanents.map((permanent, index) => ({
        ...permanent,
        pileId: permanent.key,
        tapped: index % 2 === 0,
        damage: index % 2 === 0 ? 12 : 1,
        gainedKeywords: ['deathtouch'],
        counters: index % 2 === 0 ? 12 : -3,
        ...(index === 1 ? { namedCounters: { FIRST_STRIKE: 123, P2P2: 12 } } : {}),
        targetedBy: [{ order: 1, source: 'Equipment' }],
        stats: { power: 5, toughness: 15 },
        art,
      })),
    },
  });
  const you = decorated(position.you);
  const host = you.battlefield.permanents[0]!;
  const opponent = decorated(position.opponent);
  const blocker = opponent.battlefield.permanents[0]!;
  const props = {
    ...position,
    you: {
      ...you,
      battlefield: {
        ...you.battlefield,
        permanents: [
          {
            ...host,
            tapped: !resting,
            attacking: !resting,
            blockedBy: resting ? [] : [blocker.card.name],
            attachments: [EQUIPMENT.name],
          },
          ...you.battlefield.permanents.slice(1),
          {
            key: 'equipment',
            card: EQUIPMENT,
            art,
            attachedTo: host.card.name,
            attachedToKey: host.key,
          },
        ],
      },
    },
    opponent: {
      ...opponent,
      battlefield: {
        ...opponent.battlefield,
        permanents: [
          {
            ...blocker,
            tapped: false,
            blocking: !resting,
            blockingKeys: resting ? [] : [host.key],
            blockingAttackers: resting ? [] : [host.card.name],
            ...(resting ? { attachments: [EQUIPMENT.name] } : {}),
          },
          ...opponent.battlefield.permanents.slice(1),
          ...(resting
            ? [
                {
                  key: 'opponent-equipment',
                  card: EQUIPMENT,
                  art,
                  attachedTo: blocker.card.name,
                  attachedToKey: blocker.key,
                },
              ]
            : []),
        ],
      },
    },
  };
  const root = resolve('.');
  const bundle = await build({
    stdin: {
      contents: `import {createElement as h} from 'react';
import {createRoot} from 'react-dom/client';
import {Shell} from '${root}/packages/ui/src/app/Shell';
import {Board} from '${root}/packages/ui/src/board/Board';
const props=${JSON.stringify(props)};
for(const side of [props.you,props.opponent]) side.battlefield.onSelect = p => {document.body.dataset.selected=p.key};
createRoot(document.getElementById('root')).render(h(Shell,{mode:'play',onSelectMode:()=>{},children:h('div',{className:'mtg-live'},h('div',{className:'mtg-play'},h('div',{className:'mtg-play__table'},h(Board,props))))}));`,
      resolveDir: root,
    },
    bundle: true,
    write: false,
    format: 'iife',
    platform: 'browser',
    alias: { 'node:crypto': resolve('packages/ui/src/shims/node-crypto.ts') },
    logLevel: 'silent',
    define: { 'process.env.NODE_ENV': '"production"' },
  });
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><style>${uiStyleSheet()}</style></head><body><div id="root"></div><script>${bundle.outputFiles[0]!.text}</script></body></html>`;
}

const MEASURE = `(async () => {
  for(let frame=0;frame<4;frame++) await new Promise(requestAnimationFrame);
  const intersects = (a,b) => Math.min(a.right,b.right)-Math.max(a.left,b.left)>0.5 && Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>0.5;
  const errors=[]; let marks=0, damages=0;
  const allFaces=[...document.querySelectorAll('.mtg-slot[data-slot=play] > .mtg-card')].map(x=>({key:x.parentElement.dataset.permanentKey,box:x.getBoundingClientRect()}));
  for(const slot of document.querySelectorAll('.mtg-slot[data-slot=play]')) {
    const face=slot.querySelector(':scope > .mtg-card');
    if(!face || !face.getClientRects().length) continue;
    const strip=slot.querySelector(':scope > .mtg-slot__status');
    if(!strip) continue;
    const gutter=strip.getBoundingClientRect();
    const slotBox=slot.getBoundingClientRect();
    const style=getComputedStyle(slot);
    const reserved=parseFloat(style.marginInlineEnd);
    if(reserved<gutter.width+1.5 || gutter.left<slotBox.right-0.5 || gutter.right>slotBox.right+reserved+0.5)
      errors.push('gutter does not fit within reserved space beside the card');
    if(gutter.top<slotBox.top-0.5 || gutter.bottom>slotBox.bottom+0.5) errors.push('gutter exceeds row height');
    for(const other of allFaces.filter(f=>intersects(gutter,f.box))) errors.push({kind:'gutter overlaps a face',host:slot.dataset.permanentKey,other:other.key,gutter:gutter.toJSON(),face:other.box.toJSON()});
    const targets=slot.querySelectorAll(':scope > .mtg-slot__marks > [data-mark^=targeted-]');
    if(targets.length!==1) errors.push('target mark lost its anchored row');
    const ink=[...face.querySelectorAll('.mtg-card__name,.mtg-card__type,.mtg-card__corner,.mtg-card__pt')]
      .filter(x=>x.getClientRects().length).map(x=>x.getBoundingClientRect());
    for(const mark of strip.children) {
      marks++; const b=mark.getBoundingClientRect();
      if(ink.some(x=>intersects(b,x))) errors.push({mark:mark.dataset.mark,kind:'ink collision',b:b.toJSON(),ink:ink.map(x=>x.toJSON()),tapped:slot.dataset.tapped,slot:slotBox.toJSON(),style:slot.getAttribute('style')});
      if(b.left<gutter.left-0.5 || b.right>gutter.right+0.5 || b.top<gutter.top-0.5 || b.bottom>gutter.bottom+0.5)
        errors.push({mark:mark.dataset.mark,kind:'outside gutter'});
      if(getComputedStyle(mark).fontSize!=='10px' || b.height>13.5) errors.push('badge text shrank or wrapped');
      if(mark.dataset.mark==='damage') {
        damages++;
        if(b.height>13.5 || !['1','12'].includes(mark.textContent)) errors.push('damage wrapped or lost amount');
      }
    }
  }
  let reached=0,hits=0;
  for(const row of document.querySelectorAll('.mtg-board__spells')) {
    const slots=[...row.querySelectorAll('.mtg-slot[data-slot=play]')];
    for(const slot of slots) {
      const face=slot.querySelector(':scope > .mtg-card');
      face.scrollIntoView({block:'nearest',inline:'center'});
      const b=face.getBoundingClientRect();
      const mat=slot.closest('.mtg-board');
      for(const aiming of [false,true]) {
        mat.dataset.aiming=String(aiming);
        const points=aiming ? [[0.5,0.5]] : [[0.5,0.5],[0.2,0.2],[0.8,0.2],[0.2,0.8],[0.8,0.8]];
        const clear=points.some(([x,y])=>document.elementFromPoint(b.left+b.width*x,b.top+b.height*y)?.closest('.mtg-card')===face);
        if(!clear) errors.push({kind:'card is not hittable',aiming,box:b.toJSON()}); else hits++;
      }
      mat.dataset.aiming='false';
    }
    const last=slots.at(-1)?.querySelector(':scope > .mtg-slot__status');
    if(last) {
      row.scrollLeft=row.scrollWidth;
      const b=last.getBoundingClientRect(),r=row.getBoundingClientRect();
      if(b.right>r.right+0.5 || b.left<r.left-0.5) errors.push('final gutter not scroll reachable'); else reached++;
    }
  }
  return {errors,marks,damages,reached,hits,loaded:[...document.querySelectorAll('.mtg-board__spells .mtg-art img')].filter(i=>i.complete&&i.naturalWidth>0).length,coarse:matchMedia('(pointer:coarse)').matches};
})()`;

browserIt(
  'keeps equipped combat and crowded status badges compact and clear of printed information',
  async () => {
    const directory = await mkdtemp(join(tmpdir(), 'mtg-status-marks-'));
    const chrome = await launchChrome(join(directory, 'chrome'));
    try {
      for (const [count, loaded, resting] of [
        [4, false, false],
        [12, false, false],
        [12, false, true],
        [12, true, true],
      ] as const) {
        const name = `marks-${String(count)}-${String(loaded)}-${String(resting)}.html`;
        const file = join(directory, name);
        const html = await page(count, loaded, resting);
        await writeFile(file, html);
        if (process.env['MTG_BADGE_EVIDENCE'])
          await writeFile(join(process.env['MTG_BADGE_EVIDENCE'], name), html);
        for (const [width, height, notch] of [
          [1024, 768, 'none'],
          [1280, 800, 'none'],
          [1440, 900, 'none'],
          [844, 390, 'left'],
          [844, 390, 'right'],
          [844, 320, 'left'],
          [844, 320, 'right'],
        ] as const) {
          const measured = await measurePage(
            chrome.client,
            file,
            width!,
            height!,
            MEASURE,
            `${String(count)} status-mark creatures at ${String(width)}x${String(height)}`,
            '.mtg-slot > .mtg-card',
            true,
            width === 844
              ? {
                  mobile: true,
                  pointer: 'coarse',
                  safeArea: {
                    top: 0,
                    bottom: 21,
                    left: notch === 'left' ? 59 : 0,
                    right: notch === 'right' ? 59 : 0,
                  },
                }
              : {},
          );
          expect(
            measured['errors'],
            JSON.stringify({ count, loaded, resting, width, height, measured }),
          ).toEqual([]);
          expect(measured['damages']).toBe(count * 2);
          expect(Number(measured['marks'])).toBeGreaterThan(count * 4);
          expect(Number(measured['reached'])).toBeGreaterThan(0);
          expect(Number(measured['hits'])).toBeGreaterThan(0);
          if (loaded) expect(Number(measured['loaded'])).toBeGreaterThanOrEqual(count * 2);
          expect(measured['coarse']).toBe(width === 844);
        }
      }
    } finally {
      await shutdownChrome(chrome);
      await rm(directory, { recursive: true, force: true });
    }
  },
  120_000,
);
