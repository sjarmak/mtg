// @vitest-environment node
/**
 * Forge-supplied text on the play screen draws its mana tokens as symbols.
 *
 * mtg-lab issue 347. The Forge bridge offers a dual land's colors as
 * `Activate Botanical Sanctum for {U}` and `... for {G}`, prompts a payment as
 * `Pay {U} for Brainstorm.`, and logs `{G}` the same way. Card faces, the pool
 * and the command zone painted those tokens through `card/SymbolText.ts`; the
 * choice buttons, the prompt line and the game log printed the braces as text.
 *
 * The rig reads each of those three regions at a desktop and a phone width
 * and asks for two things: every token is a painted symbol carrying its token
 * as `data-symbol`, and no brace is left in a text node outside a symbol. The
 * second is the one that fails on the old code, which painted nothing.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect } from 'vitest';
import { browserIt, launchChrome, measurePage, reason, shutdownChrome } from '../support/chrome';
import { livePage } from '../support/live-page';

const ENTRY = join(dirname(fileURLToPath(import.meta.url)), 'backend-mana-symbols-live-entry.ts');

const VIEWPORTS = [
  [1440, 900],
  [390, 844],
] as const;

/** Per region: the painted tokens in order, and any brace left in plain text. */
const MEASURE = `(() => {
  const region = (selector) => {
    const roots = [...document.querySelectorAll(selector)];
    const symbols = roots.flatMap((root) =>
      [...root.querySelectorAll('abbr.mtg-symbol')].map((symbol) => ({
        token: symbol.getAttribute('data-symbol'),
        painted: symbol.getBoundingClientRect().width > 0,
      })),
    );
    const raw = roots.flatMap((root) => {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      const left = [];
      for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
        if (node.parentElement?.closest('abbr.mtg-symbol') === null && /[{}]/.test(node.textContent ?? '')) {
          left.push(node.textContent);
        }
      }
      return left;
    });
    return { roots: roots.length, symbols, raw, text: roots.map((root) => root.textContent) };
  };
  return {
    documentWidth: document.documentElement.scrollWidth,
    choices: region('button.mtg-choice'),
    prompt: region('.mtg-prompt__explain'),
    log: region('.mtg-log__text'),
  };
})()`;

interface Region {
  readonly roots: number;
  readonly symbols: readonly { readonly token: string | null; readonly painted: boolean }[];
  readonly raw: readonly string[];
  readonly text: readonly string[];
}

function expectPainted(region: Region, tokens: readonly string[], text: readonly string[]): void {
  expect(region.raw).toEqual([]);
  expect(region.symbols.map((symbol) => symbol.token)).toEqual(tokens);
  expect(region.symbols.every((symbol) => symbol.painted)).toBe(true);
  // The token stays the element's own text, so copy, find and a screen reader
  // still read the sentence Forge wrote.
  expect(region.text).toEqual(text);
}

describe('Forge mana tokens on the play screen in a real browser', () => {
  browserIt(
    'paints the choice buttons, the prompt and the log at desktop and phone widths',
    async () => {
      const directory = await mkdtemp(join(tmpdir(), 'mtg-backend-mana-symbols-'));
      const file = join(directory, 'mana-symbols.html');
      await writeFile(file, await livePage(ENTRY, 'Backend mana symbols'), 'utf8');
      let chrome: Awaited<ReturnType<typeof launchChrome>> | null = null;
      let bodyError: unknown;
      try {
        chrome = await launchChrome(join(directory, 'chrome'));
        for (const [width, height] of VIEWPORTS) {
          const measured = (await measurePage(
            chrome.client,
            file,
            width,
            height,
            MEASURE,
            `backend mana symbols ${String(width)}x${String(height)}`,
            'button.mtg-choice',
          )) as unknown as {
            readonly documentWidth: number;
            readonly choices: Region;
            readonly prompt: Region;
            readonly log: Region;
          };
          expect(measured.documentWidth).toBeLessThanOrEqual(width);
          expectPainted(
            measured.choices,
            ['{U}', '{G}'],
            ['Activate Botanical Sanctum for {U}', 'Activate Botanical Sanctum for {G}'],
          );
          expectPainted(measured.prompt, ['{U}'], ['Pay {U} for Brainstorm.']);
          expectPainted(measured.log, ['{G}'], ['You tapped Botanical Sanctum for {G}.']);
        }
      } catch (error) {
        bodyError = error;
      }
      const cleanupErrors: Error[] = [];
      if (chrome !== null) {
        try {
          await shutdownChrome(chrome);
        } catch (error) {
          cleanupErrors.push(error instanceof Error ? error : new Error(reason(error)));
        }
      }
      try {
        await rm(directory, { recursive: true, force: true });
      } catch (error) {
        cleanupErrors.push(error instanceof Error ? error : new Error(reason(error)));
      }
      if (bodyError !== undefined) {
        cleanupErrors.unshift(bodyError instanceof Error ? bodyError : new Error(reason(bodyError)));
      }
      if (cleanupErrors.length > 0) {
        throw new AggregateError(
          cleanupErrors,
          `browser mana-symbol proof or cleanup failed: ${cleanupErrors.map((error) => error.message).join('; ')}`,
        );
      }
    },
    180_000,
  );
});
