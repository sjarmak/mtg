/**
 * How many times a seat may pay a repeatable keyword cost is bounded by the
 * mana it has.
 *
 * Forge asks Multikicker and Replicate with a ceiling of `Integer.MAX_VALUE`,
 * and the bridge forwarded that ceiling, so the number question offered
 * windows into the billions. A pilot that picked from them chose 100,010,000
 * kicks of Everflowing Chalice and Forge then spent longer than the bridge's
 * 180-second answer budget resolving it. With four lands and a {2} kicker the
 * most a seat can pay is two, so that is the most the question offers.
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

const CHALICE = 'Everflowing Chalice';

const table: SessionSpec = {
  content: { kind: 'printed', format: 'legacy-cube-2021-08' },
  seats: [
    {
      name: 'Seat zero',
      controller: 'local',
      deck: { name: 'zero', cards: [{ name: 'Mountain', count: 60 }] },
    },
    { name: 'Seat one', controller: 'engine', deck: { name: 'one', cards: [{ name: 'Island', count: 60 }] } },
  ],
  seed: 'keyword-cost-repeat-clamp-v1',
  maximumTurns: 2,
};

describe.skipIf(!required)("a repeatable keyword cost's count", () => {
  it('offers only as many Multikicker payments as the lands can make', async () => {
    if (!compiled && process.env['MTG_FORGE_TEST_SNAPSHOT'] === undefined)
      throw new Error('Installed Forge required');
    const backend = await snapshotForgeScenarioBackend(
      {
        schemaVersion: 1 as const,
        active: 0 as const,
        phase: 'MAIN1' as const,
        seats: [
          {
            life: 20,
            hand: [CHALICE],
            library: Array<string>(10).fill('Mountain'),
            battlefield: ['Mountain', 'Mountain', 'Mountain', 'Mountain'],
            graveyard: [],
          },
          { life: 20, hand: [], library: Array<string>(10).fill('Island'), battlefield: [], graveyard: [] },
        ],
      },
      compiled ? { compiledBridgeClasses: compiled.classDirectory } : {},
    );
    if (backend === null) throw new Error('Installed Forge required');
    let session: ObservedSession | undefined;
    const trace: string[] = [];
    try {
      const opened = await backend.open(table);
      if (!opened.ok) throw new Error(opened.error.message);
      session = opened.session;
      let cast = false;
      let offered: readonly string[] | undefined;
      for (let index = 0; index < 60 && session.status === 'awaiting'; index += 1) {
        const decision = session.decision;
        if (decision === null) throw new Error('Missing decision');
        trace.push(`${decision.kind}: ${decision.options.map((o) => o.text).join(' | ')}`);
        const chalice = session.view.seats[0].battlefield.find((card) => card.name === CHALICE);
        if (chalice !== undefined && session.view.stack.length === 0) {
          expect(Object.values(chalice.counters), trace.join('\n')).toEqual([2]);
          break;
        }
        let move: string | undefined;
        if (decision.kind === 'priority' && decision.seat === 0 && !cast) {
          move = decision.options.find((o) => o.text.startsWith(`${CHALICE}:`))?.id;
          cast = move !== undefined;
        } else if (decision.kind === 'number' && offered === undefined) {
          offered = decision.options.map((o) => o.text);
          move = decision.options.find((o) => o.text === 'Choose 2')?.id;
        } else if (decision.kind === 'mana-payment') {
          move = decision.options.find((o) => o.id.startsWith('mana-source-'))?.id;
        }
        move ??= decision.options.find((o) => o.text === 'Pass priority')?.id;
        if (move === undefined) throw new Error(`Unhandled decision\n${trace.join('\n')}`);
        const advanced = await session.submit(move);
        if (!advanced.ok) throw new Error(`${advanced.error.message}\n${trace.join('\n')}`);
        session = advanced.session;
      }
      expect(offered, trace.join('\n')).toEqual(['Choose 0', 'Choose 1', 'Choose 2']);
    } finally {
      await session?.close();
      await backend.shutdown?.();
    }
  }, 180_000);
});
