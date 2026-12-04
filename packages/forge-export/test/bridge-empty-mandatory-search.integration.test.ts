/**
 * A mandatory library search that finds nothing is a failed find, not a stop.
 *
 * Demonic Tutor's search carries `Mandatory$ True`, so Forge offers no decline,
 * and with an empty library its candidate list is empty too. The scoped
 * single-zone chooser used to hand that empty list to the seat, the bridge
 * refused it as "Forge offered an empty local choice", and the match ended. A
 * whole Commander game on Draconic Domination stopped that way. The rules say
 * the search simply finds nothing (CR 701.19b), so the spell resolves and the
 * game goes on.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ObservedSession, SessionSpec } from '@mtg/engine';
import { compileInstalledForgeBridge } from '../src/observed/installed';
import { snapshotForgeScenarioBackend } from './support/snapshot-backend';

const required = process.env['MTG_REQUIRE_FORGE_BRIDGE'] === '1';
let compiled: ReturnType<typeof compileInstalledForgeBridge>;

beforeAll(() => {
  if (required && process.env['MTG_FORGE_TEST_SNAPSHOT'] === undefined)
    compiled = compileInstalledForgeBridge();
});
afterAll(() => compiled?.dispose());

const TUTOR = 'Demonic Tutor';

const table: SessionSpec = {
  content: { kind: 'printed', format: 'akh-hou' },
  seats: [
    { name: 'Seat zero', controller: 'local', deck: { name: 'zero', cards: [{ name: 'Swamp', count: 60 }] } },
    { name: 'Seat one', controller: 'engine', deck: { name: 'one', cards: [{ name: 'Island', count: 60 }] } },
  ],
  seed: 'empty-mandatory-search-v1',
  maximumTurns: 2,
};

describe.skipIf(!required)('a mandatory search of an empty library', () => {
  it('resolves Demonic Tutor as a failed find and keeps the game going', async () => {
    if (!compiled && process.env['MTG_FORGE_TEST_SNAPSHOT'] === undefined)
      throw new Error('Installed Forge required');
    const backend = await snapshotForgeScenarioBackend(
      {
        schemaVersion: 1 as const,
        active: 0 as const,
        phase: 'MAIN1' as const,
        seats: [
          { life: 20, hand: [TUTOR], library: [], battlefield: ['Swamp', 'Swamp'], graveyard: [] },
          { life: 20, hand: [], library: Array<string>(10).fill('Island'), battlefield: [], graveyard: [] },
        ],
      },
      {
        ...(compiled ? { compiledBridgeClasses: compiled.classDirectory } : {}),
        diagnosticCardNames: [TUTOR, 'Swamp', 'Island'],
      },
    );
    if (backend === null) throw new Error('Installed Forge required');
    let session: ObservedSession | undefined;
    const trace: string[] = [];
    try {
      const opened = await backend.open(table);
      if (!opened.ok) throw new Error(opened.error.message);
      session = opened.session;
      let cast = false;
      let stacked = false;
      let resolved = false;
      for (let index = 0; index < 60 && session.status === 'awaiting'; index += 1) {
        const decision = session.decision;
        if (decision === null) throw new Error('Missing decision');
        trace.push(`${decision.kind}: ${decision.options.map((o) => o.text).join(' | ')}`);
        if (session.view.stack.length > 0) stacked = true;
        if (stacked && session.view.stack.length === 0) {
          resolved = session.view.seats[0].graveyard.some((card) => card.name === TUTOR);
          break;
        }
        let move: string | undefined;
        if (decision.kind === 'priority' && decision.seat === 0 && !cast) {
          move = decision.options.find((o) => o.text.startsWith(`${TUTOR}:`))?.id;
          cast = move !== undefined;
        } else if (decision.kind === 'mana-payment') {
          move = decision.options.find((o) => o.id.startsWith('mana-source-'))?.id;
        }
        move ??= decision.options.find((o) => o.text === 'Pass priority')?.id;
        if (move === undefined) throw new Error(`Unhandled decision\n${trace.join('\n')}`);
        const advanced = await session.submit(move);
        if (!advanced.ok) throw new Error(`${advanced.error.message}\n${trace.join('\n')}`);
        session = advanced.session;
      }
      expect(cast, trace.join('\n')).toBe(true);
      expect(resolved, trace.join('\n')).toBe(true);
      expect(session.status, trace.join('\n')).toBe('awaiting');
    } finally {
      await session?.close();
      await backend.shutdown?.();
    }
  }, 180_000);
});
