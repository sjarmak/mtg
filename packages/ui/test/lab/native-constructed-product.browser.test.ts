import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect } from 'vitest';
import { parseCardsDocumentJson } from '@mtg/dsl';
import { objectTable, stateFingerprint } from '@mtg/kernel';
import type { GameSession, GameState, objectRecord } from '@mtg/kernel';
import { parsePrintedConstructedFormat } from '@mtg/printed-card';
import { readSetLibrary, stageSetBundles } from '../../tools/stage-set-bundles';
import { readSetDocument } from '../../tools/resolve-set';
import { REFERENCE_TOOL } from '../../tools/refresh-reference';
import { readNativeConstructedInventory } from '../../src/lab/native-constructed';
import { nativeConstructedView } from '../../src/lab/native-constructed-interaction';
import {
  openNativeConstructedReplay,
  recordNativeConstructedReplay,
} from '../../src/lab/native-constructed-replay';
import { dealNativeConstructedGame } from '../../src/routes/play/deal';
import { browserIt, cleanupTarget, launchChrome, shutdownChrome } from '../support/chrome';
import { livePage } from '../support/live-page';

browserIt(
  'plays all four qualified M11 decks and reopens saved match links through main without Forge',
  async () => {
    const directory = await mkdtemp(join(tmpdir(), 'native-constructed-product-'));
    const profile = await mkdtemp(join(tmpdir(), 'native-constructed-product-chrome-'));
    const chrome = await launchChrome(profile);
    let targetId = '';
    let sessionId = '';
    let context = 'setup';
    const evaluate = async (expression: string, timeoutMs = 4_000): Promise<unknown> => {
      const result = await chrome.client
        .call(
          'Runtime.evaluate',
          { expression, returnByValue: true, awaitPromise: true },
          sessionId,
          timeoutMs,
        )
        .catch((cause: unknown) => {
          throw new Error(`${context}: ${expression}`, { cause });
        });
      if (result['exceptionDetails']) throw new Error(JSON.stringify(result['exceptionDetails']));
      return (result['result'] as { value: unknown }).value;
    };
    const until = (predicate: string) =>
      evaluate(
        `new Promise((resolve,reject)=>{
    const deadline=Date.now()+15000; const check=()=>{
      if(${predicate})return resolve(true);
      if(Date.now()>deadline)return reject(Error(${JSON.stringify(context)}+': '+${JSON.stringify(predicate)}+' did not arrive: '+document.body.innerText));
      setTimeout(check,25);
    };check();
  })`,
        16_000,
      );
    const click = async (name: string) => {
      const matches = `[...document.querySelectorAll('button')].find(b=>!b.disabled&&(b.getAttribute('aria-label')||b.textContent.trim())===${JSON.stringify(name)})`;
      await until(matches);
      await evaluate(`${matches}.click()`);
    };
    const checkpointRead = `localStorage.getItem(Object.keys(localStorage).find(key=>key.startsWith('mtg.play.checkpoint.v1:')))`;
    try {
      execFileSync(process.execPath, ['--import', 'tsx', REFERENCE_TOOL, '--out', directory, '--set', 'M11']);
      const [formatInput, catalog, limited] = await Promise.all(
        ['m11-constructed-format-v1.json', 'm11-printed-catalog-v1.json', 'm11-limited-format-v1.json'].map(
          async (name) => JSON.parse(await readFile(`packages/data/data/m11/${name}`, 'utf8')) as unknown,
        ),
      );
      const setJson = await readFile(join(directory, 'm11/set.json'), 'utf8');
      const selected = readSetDocument(join(directory, 'm11/set.json'), 'Pinned emitter');
      if (!selected.ok) throw new Error(selected.message);
      const publicDir = join(directory, 'public');
      const staged = await stageSetBundles(readSetLibrary([], selected), publicDir, process.cwd());
      const row = staged.index.sets.find((entry) => entry.code === 'M11')!;
      const inventoryUrl = row.nativeConstructedInventoryUrl!;
      const inventory = readNativeConstructedInventory(
        JSON.parse(await readFile(join(publicDir, inventoryUrl), 'utf8')),
      );
      const format = inventory.formats[0]!;
      expect(format.decks.filter((deck) => deck.native.kind === 'available')).toHaveLength(4);
      const cards = new Map(parseCardsDocumentJson(setJson).map((card) => [card.id, card]));
      const deckIds = ['white-blue-flyers', 'blue-black-control', 'black-red-sacrifice', 'red-green-ramp'];
      expect(format.decks.map((deck) => deck.id).toSorted()).toEqual(deckIds.toSorted());
      const printed = parsePrintedConstructedFormat(formatInput);
      const documents: Record<string, unknown> = {
        'sets/index.json': JSON.parse(await readFile(join(publicDir, 'sets/index.json'), 'utf8')),
        [row.setUrl]: JSON.parse(await readFile(join(publicDir, row.setUrl), 'utf8')),
        [inventoryUrl]: inventory,
        'formats/index.json': {
          schemaVersion: 2,
          formats: [
            {
              id: 'm11',
              name: 'Magic 2011',
              kind: 'limited',
              formatUrl: 'formats/m11/limited.json',
              constructedFormatUrl: 'formats/m11/constructed.json',
              constructedAdmissionUrl: 'formats/m11/admission.json',
              catalogs: [{ code: 'M11', url: 'formats/m11/catalog.json' }],
              availability: {
                browse: 'available',
                draft: 'unavailable',
                sealed: 'unavailable',
                play: { status: 'supported', reason: 'Fixture Forge availability.' },
              },
            },
          ],
        },
        'formats/m11/limited.json': limited,
        'formats/m11/constructed.json': formatInput,
        'formats/m11/catalog.json': catalog,
        'formats/m11/admission.json': {
          schemaVersion: 1,
          formatId: 'm11',
          cards: [...new Set(printed.decks.flatMap((deck) => deck.cards.map((slot) => slot.physicalId)))],
        },
      };
      const page = await livePage(
        fileURLToPath(new URL('./live-native-constructed-product-entry.ts', import.meta.url)),
        'Native Constructed product entry',
      );
      targetId = String(
        (await chrome.client.call('Target.createTarget', { url: 'about:blank' }))['targetId'],
      );
      sessionId = String(
        (await chrome.client.call('Target.attachToTarget', { targetId, flatten: true }))['sessionId'],
      );
      await chrome.client.call('Page.enable', {}, sessionId);
      for (const [viewportIndex, [width, height]] of (
        [
          [844, 390],
          [1440, 900],
          [390, 844],
          [1024, 768],
        ] as const
      ).entries()) {
        const selection = {
          formatId: 'm11',
          deckIds: [deckIds[viewportIndex]!, deckIds[(viewportIndex + 1) % deckIds.length]!] as [
            string,
            string,
          ],
          seed: 'm11/product-entry/v1',
        };
        await chrome.client.call(
          'Emulation.setDeviceMetricsOverride',
          { width, height, deviceScaleFactor: 1, mobile: width < 1025 },
          sessionId,
        );
        for (const assets of [
          'qualified',
          'missing-inventory',
          'missing-set',
          'mismatched-inventory',
          'mismatched-set',
        ] as const) {
          context = `${String(width)}x${String(height)}, assets=${assets}`;
          const resources = structuredClone(documents);
          if (assets === 'missing-inventory') delete resources[inventoryUrl];
          if (assets === 'missing-set') delete resources[row.setUrl];
          if (assets === 'mismatched-inventory')
            resources[inventoryUrl] = { ...inventory, formats: [{ ...format, startingLife: 21 }] };
          if (assets === 'mismatched-set') {
            const set = resources[row.setUrl] as { cards: { name: string }[] };
            set.cards[0]!.name += ' altered';
          }
          const fixture = `<script>globalThis.nativeConstructedFixture=${JSON.stringify({ documents: resources }).replaceAll('<', String.raw`\u003c`)};</script>`;
          const path = join(directory, `product-${width}-${assets}.html`);
          await writeFile(path, page.replace('<script>', `${fixture}<script>`));
          await chrome.client.call(
            'Page.navigate',
            {
              url: `${pathToFileURL(path).href}#/play/constructed?source=printed%3Am11&deck=${selection.deckIds[0]}&against=${selection.deckIds[1]}&seed=${selection.seed}`,
            },
            sessionId,
          );
          if (assets !== 'qualified') {
            await until(
              `document.querySelector('[role="alert"]')?.textContent.includes('Native Constructed could not be loaded:')`,
            );
            await until(
              `[...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='Play Forge match')`,
            );
            expect(
              await evaluate(
                `document.querySelector('.mtg-live')===null&&![...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='Play against bot')`,
              ),
            ).toBe(true);
            continue;
          }
          await evaluate('localStorage.clear()');
          await click('Play against bot');
          await click('Roll for first');
          await click('Skip the roll');
          await click('Begin');
          await click('Keep this hand');
          let landPlayed = false;
          let turn = 0;
          for (let step = 0; step < 80 && turn < 3; step += 1) {
            await until(`document.querySelector('.mtg-live')?.getAttribute('aria-busy')!=='true'`);
            const beforeAction = await evaluate(checkpointRead);
            const action = await evaluate(`(() => {
            const land=document.querySelector('[data-slot="hand"] > button.mtg-card[data-land="true"][data-interactive="true"]:not(:disabled)');
            const pass=document.querySelector('.mtg-play__pass:not(:disabled)');
            const empty=[...document.querySelectorAll('.mtg-choice:not(:disabled)')].find(b=>['declareAttackers','declareBlockers'].includes(b.dataset.kind));
            const button=land||pass||empty;
            if(!button)throw Error('No advancing action: '+document.body.innerText);
            const key=land?.closest('[data-permanent-key]')?.dataset.permanentKey;
            button.click();return key||null;
          })()`);
            if (typeof action === 'string') {
              await until(
                `[...document.querySelectorAll('[data-slot="play"][data-permanent-key]')].some(card=>card.dataset.permanentKey===${JSON.stringify(action)})`,
              );
              landPlayed = true;
            }
            await until(`(${checkpointRead})!==${JSON.stringify(beforeAction)}`);
            turn = Number(
              await evaluate(
                `Number((document.querySelector('.mtg-turnstops')?.textContent||document.body.innerText).match(/Turn ([0-9]+):/)?.[1]||0)`,
              ),
            );
          }
          expect(landPlayed).toBe(true);
          expect(turn).toBeGreaterThanOrEqual(3);
          expect(
            await evaluate(
              `document.querySelectorAll('[data-slot="hand"] .mtg-card').length>0&&document.querySelector('.mtg-live [role="alert"]')===null`,
            ),
          ).toBe(true);
          const capture = String(await evaluate(checkpointRead));
          const saved = JSON.parse(capture) as {
            session: Omit<GameSession, 'seats' | 'state'> & {
              state: Omit<GameState, 'objects'> & { objects: ReturnType<typeof objectRecord> };
            };
          };
          const { seats } = dealNativeConstructedGame(
            inventory,
            cards,
            selection.formatId,
            selection.deckIds,
            selection.seed,
          );
          const actual: GameSession = {
            ...saved.session,
            seats,
            state: { ...saved.session.state, objects: objectTable(saved.session.state.objects) },
          };
          for (const player of [0, 1])
            expect(
              actual.events.some((event) => event.type === 'landPlayed' && event.player === player),
            ).toBe(true);
          const record = await recordNativeConstructedReplay(inventory, cards, {
            ...selection,
            moves: actual.choices,
          });
          expect(record.finalStateSha256).toBe(stateFingerprint(actual.state));
          for (const viewer of [0, 1] as const)
            expect(
              await openNativeConstructedReplay(inventory, cards, JSON.parse(JSON.stringify(record)), viewer),
            ).toEqual(nativeConstructedView(actual, viewer));
          await chrome.client.call('Page.reload', {}, sessionId);
          await click('Play against bot');
          await until(`document.querySelector('.mtg-live [data-slot="hand"] .mtg-card')`);
          const reopened = String(await evaluate(checkpointRead));
          expect(JSON.parse(reopened)).toEqual(JSON.parse(capture));
          expect(
            await evaluate(
              `Number((document.querySelector('.mtg-turnstops')?.textContent||document.body.innerText).match(/Turn ([0-9]+):/)?.[1]||0)`,
            ),
          ).toBe(turn);
          expect(
            await evaluate(
              `[...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='Roll for first')`,
            ),
          ).toBe(false);
          await click('Game');
          await click('Back to Constructed decks');
          await click('Play against bot');
          await until(`document.querySelector('.mtg-live [data-slot="hand"] .mtg-card')`);
          expect(JSON.parse(String(await evaluate(checkpointRead)))).toEqual(JSON.parse(capture));

          if (width !== 390) continue;
          context = 'M11 saved match reopen after shelf edits';
          const shelfKey = 'mtg.m11.saved-decks.v1';
          const shelf = ['Alpha', 'Beta'].map((name, seat) => ({
            id: `saved/${name}`,
            deck: {
              schemaVersion: 1,
              formatId: 'm11',
              name,
              slots:
                seat === 0
                  ? [
                      { cardId: 'm11-234', count: 1 },
                      { cardId: 'm11-230', count: 60 },
                    ]
                  : [
                      { cardId: 'm11-230', count: 1 },
                      { cardId: 'm11-234', count: 60 },
                    ],
            },
          }));
          const route = '#/play/constructed?seed=m11%2Fproduct-entry%2Fv1&source=printed%3Am11';
          const go = (hash: string) => evaluate(`location.hash=${JSON.stringify(hash)}`);
          await evaluate(
            `localStorage.clear(); localStorage.setItem(${JSON.stringify(shelfKey)}, ${JSON.stringify(JSON.stringify(shelf))})`,
          );
          await go(`${route}&deck=saved%2FAlpha&against=saved%2FBeta`);
          await chrome.client.call('Page.reload', {}, sessionId);
          await until(`document.body?.innerText.includes('Edit Alpha')`);
          await click('Play against bot');
          await click('Roll for first');
          await click('Skip the roll');
          await click('Begin');
          await click('Keep this hand');
          const land = `[data-slot="hand"] > button.mtg-card[data-land="true"][data-interactive="true"]:not(:disabled)`;
          await until(`document.querySelector(${JSON.stringify(land)})`);
          await evaluate(`document.querySelector(${JSON.stringify(land)}).click()`);
          await until(`document.querySelector('[data-slot="play"][data-permanent-key]')`);
          await until(
            `JSON.parse(${checkpointRead})?.session.events.some(e=>e.type==='landPlayed'&&e.player===0)`,
          );
          const played = JSON.parse(String(await evaluate(checkpointRead))) as unknown;
          const originalHash = String(await evaluate('location.hash'));
          expect(originalHash).toContain('nativeMatch=');
          await click('Game');
          await click('Back to Constructed decks');
          for (const name of ['Alpha', 'Beta']) {
            await click(`Edit ${name}`);
            await click('Remove slot 1');
            await click('Save deck');
          }
          expect(
            JSON.parse(String(await evaluate(`localStorage.getItem(${JSON.stringify(shelfKey)})`))),
          ).toEqual(shelf.map(({ id, deck }) => ({ id, deck: { ...deck, slots: deck.slots.slice(1) } })));
          await go(originalHash);
          await until(`document.querySelector('.mtg-live [data-slot="play"][data-permanent-key]')`);
          await chrome.client.call('Page.reload', {}, sessionId);
          await until(`document.querySelector('.mtg-live [data-slot="play"][data-permanent-key]')`);
          const checkpointKeys = `Object.keys(localStorage).filter(key=>key.startsWith('mtg.play.checkpoint.v1:'))`;
          expect(await evaluate(`${checkpointKeys}.length`)).toBe(1);
          expect(JSON.parse(String(await evaluate(checkpointRead)))).toEqual(played);

          context = 'M11 saved match A survives playing match B';
          const matchId = `decodeURIComponent(new URLSearchParams(${JSON.stringify(originalHash.split('?')[1] ?? '')}).get('nativeMatch'))`;
          const readA = `localStorage.getItem(${checkpointKeys}.find(key=>key.includes(${matchId})))`;
          await click('Game');
          await click('Back to Constructed decks');
          await click('Play against bot');
          await until(`document.querySelector('.mtg-live [data-slot="hand"] .mtg-card')`);
          await until(`${checkpointKeys}.length===2`);
          await go(originalHash);
          await until(`document.querySelector('.mtg-live [data-slot="play"][data-permanent-key]')`);
          expect(JSON.parse(String(await evaluate(readA)))).toEqual(played);
          await evaluate(
            `${checkpointKeys}.filter(key=>!key.includes(${matchId})).forEach(key=>localStorage.removeItem(key))`,
          );
          context = 'M11 saved match resumes from the Constructed screen';
          await click('Game');
          await click('Back to Constructed decks');
          const resume = `[...document.querySelectorAll('button')].find(b=>b.textContent.trim().startsWith('Resume '))`;
          await until(resume);
          await evaluate(`${resume}.click()`);
          await until(`document.querySelector('.mtg-live [data-slot="play"][data-permanent-key]')`);
          expect(JSON.parse(String(await evaluate(readA)))).toEqual(played);

          context = 'M11 matching checkpoint without turn state';
          await click('Game');
          await click('Back to Constructed decks');
          await until(
            `[...document.querySelectorAll('button')].some(b=>!b.disabled&&b.textContent.trim()==='Play against bot')`,
          );
          const matchStorage = `JSON.stringify(Object.keys(localStorage).filter(key=>key.startsWith('mtg.play.checkpoint.v1:')||key.startsWith('mtg.m11.match.v1:')).sort().map(key=>[key,localStorage.getItem(key)]))`;
          const incomplete = await evaluate(`(() => {
            const key=${checkpointKeys}[0];
            const saved=JSON.parse(localStorage.getItem(key));
            delete saved.session.state.turn;
            localStorage.setItem(key,JSON.stringify(saved));
            return ${matchStorage};
          })()`);
          await go(originalHash);
          await until(`document.body?.innerText.includes('saved on older rules')`);
          expect(await evaluate('location.hash')).toBe(originalHash);
          expect(await evaluate(`document.querySelector('.mtg-live')`)).toBeNull();
          expect(await evaluate(matchStorage)).toBe(incomplete);

          context = 'M11 unverifiable links and omitted preset control';
          await evaluate(`localStorage.removeItem(${checkpointKeys}[0])`);
          await chrome.client.call('Page.reload', {}, sessionId);
          await until(`document.body?.innerText.includes('This M11 match could not be reopened')`);
          expect(await evaluate(`${checkpointKeys}.length`)).toBe(0);
          for (const param of ['deck', 'against']) {
            await go(`${route}&${param}=unknown-preset`);
            await until(
              `document.querySelector('[role="alert"]')?.textContent.includes('unknown preset deck')`,
            );
            expect(
              await evaluate(
                `document.querySelector('.mtg-live')===null&&![...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='Play against bot')`,
              ),
            ).toBe(true);
            await click('Choose decks');
            await until(`location.hash===${JSON.stringify(route)}`);
            await until(
              `[...document.querySelectorAll('button')].some(b=>!b.disabled&&b.textContent.trim()==='Play against bot')`,
            );
          }
          await click('Play against bot');
          await until(`${checkpointKeys}.length===1`);
          expect(
            await evaluate(
              `${checkpointKeys}[0].includes('white-blue-flyers')&&${checkpointKeys}[0].includes('blue-black-control')`,
            ),
          ).toBe(true);
        }
      }
    } finally {
      if (targetId && sessionId) await cleanupTarget(chrome.client, targetId, sessionId);
      await shutdownChrome(chrome);
      await rm(directory, { recursive: true, force: true });
      await rm(profile, { recursive: true, force: true });
    }
  },
  120_000,
);
