// @vitest-environment jsdom
/**
 * The installed Forge process through the entire browser session boundary.
 *
 * This belongs in `@mtg/slice` rather than `@mtg/ui`: slice tests are the
 * workspace's cross-package composition point, while putting Forge in the UI
 * manifest would make a Node-only GPL subprocess adapter look like a browser
 * dependency. Ordinary checkouts skip because the downloaded jar is untracked;
 * release verification sets MTG_REQUIRE_FORGE_BRIDGE=1 and absence is then a
 * failure, never a pass.
 *
 * This proves backend selection, transport, validation, pregame and priority
 * MoveId submission, complete local-seat agency, and terminal rendering.
 */
import { existsSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { cleanup, fireEvent, render, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { ObservedBackend, SessionSpec } from '@mtg/engine';
import { serveBackendGateway } from '@mtg/netplay';
import { BackendGame, CLOSED_SESSION_LABEL, CLOSE_GAME_LABEL, httpObservedBackend } from '@mtg/ui';

const TABLE: SessionSpec = {
  content: { kind: 'printed', format: 'legacy-cube-2021-08' },
  seats: [
    {
      name: 'Human',
      controller: 'local',
      deck: {
        name: 'human-rift',
        cards: [
          { name: 'Mountain', count: 24 },
          { name: 'Flame Rift', count: 36 },
        ],
      },
    },
    {
      name: 'Forge AI',
      controller: 'engine',
      deck: {
        name: 'ai-rift',
        cards: [
          { name: 'Mountain', count: 24 },
          { name: 'Flame Rift', count: 36 },
        ],
      },
    },
  ],
  seed: '1517-http-ui',
  maximumTurns: 30,
};

interface ForgePublicApi {
  readonly installedForgeBackend: (options: {
    readonly forgeHome: string;
    readonly userDir: string;
    readonly timeoutMs: number;
  }) => ObservedBackend | null;
}

interface ForgeSandbox {
  readonly home: string;
  readonly userDir: string;
  readonly remove: () => void;
}

const requireForge = process.env['MTG_REQUIRE_FORGE_BRIDGE'] === '1';
const forgeIt = requireForge ? it : it.skip;
const INSTALLED_FORGE_HOME = join(dirname(fileURLToPath(import.meta.url)), '../../../tools/forge/dist');

afterEach(() => {
  cleanup();
  localStorage.removeItem('mtg.play.ask-column');
});

async function forgePublicApi(): Promise<ForgePublicApi> {
  // The Forge lane lands this public export independently. Keeping the import
  // inside the required test lets this harness land first without treating an
  // unavailable implementation as an ordinary-suite skip.
  const loaded = (await import('@mtg/forge-export')) as Partial<ForgePublicApi>;
  expect(
    loaded.installedForgeBackend,
    '@mtg/forge-export must expose the finalized installed ObservedBackend adapter',
  ).toBeTypeOf('function');
  return loaded as ForgePublicApi;
}

function sandboxForge(sourceHome: string): ForgeSandbox {
  const jar = readdirSync(sourceHome).find((name) =>
    /^forge-gui-desktop-.+-jar-with-dependencies\.jar$/.test(name),
  );
  expect(jar, `MTG_REQUIRE_FORGE_BRIDGE=1 requires an installed jar under ${sourceHome}`).toBeDefined();
  if (jar === undefined) throw new Error(`no installed Forge jar under ${sourceHome}`);
  expect(
    existsSync(join(sourceHome, 'res')),
    `installed Forge has no res directory under ${sourceHome}`,
  ).toBe(true);

  // installedForgeBackend materializes a profile below forgeHome. Keep the
  // explicit shared artifact read-only by exposing its jar and res from a
  // disposable home, then delete only that mkdtemp-owned directory.
  const home = mkdtempSync(join(tmpdir(), 'mtg-forge-http-ui-'));
  symlinkSync(join(sourceHome, jar), join(home, basename(jar)));
  symlinkSync(join(sourceHome, 'res'), join(home, 'res'), 'dir');
  return {
    home,
    userDir: join(home, 'userdata'),
    remove: () => {
      rmSync(home, { force: true, recursive: true });
    },
  };
}

function phase(container: HTMLElement): string | null {
  const readable = container as unknown as {
    readonly querySelector: (
      selector: string,
    ) => { readonly getAttribute: (name: string) => string | null } | null;
  };
  return readable.querySelector('[data-session-phase]')?.getAttribute('data-session-phase') ?? null;
}

function textOf(element: HTMLElement): string {
  return (element as unknown as { readonly textContent: string | null }).textContent ?? '';
}

async function waitForDecision(container: HTMLElement): Promise<void> {
  const ui = within(container);
  await waitFor(
    () => {
      if (ui.queryByRole('alert') !== null || ui.queryByRole('dialog', { busy: false }) !== null) return;
      expect(phase(container)).not.toBeNull();
      expect(phase(container)).not.toBe('submitting');
    },
    { timeout: 120_000 },
  );
  const alert = ui.queryByRole('alert');
  if (alert !== null) throw new Error(`real Forge browser session failed: ${textOf(alert)}`);
}

async function playOpening(container: HTMLElement): Promise<void> {
  const ui = within(container);
  await waitForDecision(container);
  const chooser = ui.getByRole('dialog', { name: 'Human chooses who plays first' });
  fireEvent.click(within(chooser).getByRole('button', { name: 'Play first' }));
  await waitForDecision(container);
  expect(phase(container)).toBe('awaiting');
  const moves = ui.getByRole('group', { name: 'Legal moves' });
  fireEvent.click(within(moves).getByRole('button', { name: 'Keep this hand' }));
  await waitForDecision(container);
  const outcome = ui.getByRole('dialog', { name: 'Human plays first' });
  expect(textOf(within(outcome).getByRole('status'))).toBe('Human plays first');
  fireEvent.click(within(outcome).getByRole('button', { name: 'Begin' }));
  expect(ui.getByRole('button', { name: CLOSE_GAME_LABEL })).toBeDefined();
}

function legalMove(container: HTMLElement): HTMLElement {
  const ui = within(container);
  const moves = ui.queryByRole('group', { name: 'Legal moves' });
  const options = moves === null ? [] : within(moves).queryAllByRole('button');
  const proactive = options.find((button) => /Play Mountain|Flame Rift/.test(textOf(button)));
  if (proactive !== undefined) return proactive;
  const priority = ui.getByRole('group', { name: 'Priority' });
  const action = within(priority).getByRole('button', { name: /^(Pass|Continue)$/ });
  if ((action as unknown as { disabled: boolean }).disabled) {
    throw new Error(`Unexpected Forge choices: ${options.map(textOf).join(', ')}`);
  }
  return action;
}

describe('installed Forge through the backend-neutral browser session', () => {
  forgeIt(
    'selects Forge once, crosses real HTTP, and renders its terminal result',
    async () => {
      localStorage.setItem('mtg.play.ask-column', 'open');
      const api = await forgePublicApi();
      const sandbox = sandboxForge(INSTALLED_FORGE_HOME);
      try {
        const backend = api.installedForgeBackend({
          forgeHome: sandbox.home,
          userDir: sandbox.userDir,
          timeoutMs: 120_000,
        });
        expect(backend, 'MTG_REQUIRE_FORGE_BRIDGE=1 requires an installed Forge 2.0.14').not.toBeNull();
        if (backend === null) return;
        expect(backend.id).toBe('forge-2.0.14');

        const gateway = await serveBackendGateway({
          host: '127.0.0.1',
          port: 0,
          installed: [backend],
          routes: {
            generated: 'kernel',
            printed: { 'legacy-cube-2021-08': backend.id },
          },
        });
        try {
          const browserBackend = httpObservedBackend({
            id: backend.id,
            baseUrl: `http://127.0.0.1:${String(gateway.port)}/engine-api`,
          });
          const rendered = render(createElement(BackendGame, { backend: browserBackend, table: TABLE }));
          await playOpening(rendered.container);
          await waitForDecision(rendered.container);
          expect(phase(rendered.container)).toBe('awaiting');
          for (let submitted = 0; submitted < 300; submitted += 1) {
            fireEvent.click(legalMove(rendered.container));
            await waitForDecision(rendered.container);
            if (phase(rendered.container) === 'finished') break;
            expect(phase(rendered.container)).toBe('awaiting');
          }
          expect(phase(rendered.container)).toBe('finished');
          // Finished games expose the result through the flyout, not a standing banner.
          fireEvent.click(within(rendered.container).getByRole('button', { name: 'Game details' }));
          fireEvent.click(
            within(rendered.container).getByRole('button', {
              name: 'The game is over. The result and a new game are here.',
            }),
          );
          expect(
            await within(rendered.container).findByText(
              /^(?:Human wins|Forge AI wins|Game drawn) on turn \d+: .+$/,
            ),
          ).toBeDefined();
          expect(within(rendered.container).getByRole('region', { name: 'Game table' })).toBeDefined();
          fireEvent.click(within(rendered.container).getByRole('button', { name: CLOSE_GAME_LABEL }));
          expect(await within(rendered.container).findByText(CLOSED_SESSION_LABEL)).toBeDefined();
          rendered.unmount();
        } finally {
          await gateway.close();
        }
      } finally {
        sandbox.remove();
      }
    },
    240_000,
  );
});
