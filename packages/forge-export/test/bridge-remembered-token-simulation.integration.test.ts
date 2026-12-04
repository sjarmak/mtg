/**
 * A card that remembers a token that has left the battlefield must not end the game (#373).
 *
 * Forge 2.0.14 sets a token's zone when it moves to exile or a graveyard but never adds it
 * to that zone's list (Zone.add), so GameCopier copies no such token. Fiend Hunter remembers
 * the creature it exiled, and GameCopier then fails to map that token ("Couldn't map Human
 * Token") for every later simulated choice. The engine seat runs hybrid simulation, so its
 * next land drop or spell check reached the copier and ended the match. That is how ISD
 * Green-White Humans stopped twice at decision 101, on a Wolf token.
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

const TOKENS = 'Gather the Townsfolk';
const HUNTER = 'Fiend Hunter';

const table: SessionSpec = {
  content: { kind: 'printed', format: 'isd' },
  seats: [
    {
      name: 'Seat zero',
      controller: 'local',
      deck: { name: 'zero', cards: [{ name: 'Plains', count: 60 }] },
    },
    { name: 'Seat one', controller: 'engine', deck: { name: 'one', cards: [{ name: 'Plains', count: 60 }] } },
  ],
  seed: 'remembered-token-simulation-v1',
  maximumTurns: 8,
};

describe.skipIf(!required)('a remembered token that left the battlefield', () => {
  it('lets the engine seat keep choosing after Fiend Hunter exiles a token', async () => {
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
            hand: [TOKENS],
            library: Array<string>(10).fill('Plains'),
            battlefield: ['Plains', 'Plains'],
            graveyard: [],
          },
          {
            life: 20,
            hand: [HUNTER],
            library: Array<string>(10).fill('Plains'),
            battlefield: ['Plains', 'Plains', 'Plains'],
            graveyard: [],
          },
        ],
      },
      {
        ...(compiled ? { compiledBridgeClasses: compiled.classDirectory } : {}),
        diagnosticCardNames: [TOKENS, HUNTER, 'Plains'],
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
      for (let index = 0; index < 200 && session.status === 'awaiting'; index += 1) {
        const decision = session.decision;
        if (decision === null) throw new Error('Missing decision');
        trace.push(`${session.view.turn.number}/${session.view.turn.step} ${decision.kind}`);
        if (session.view.turn.number >= 6) break;
        let move: string | undefined;
        if (decision.kind === 'priority' && !cast) {
          move = decision.options.find((o) => o.text.startsWith(`${TOKENS}:`))?.id;
          cast = move !== undefined;
        } else if (decision.kind === 'mana-payment') {
          move = decision.options.find((o) => o.id.startsWith('mana-source-'))?.id;
        } else if (decision.kind === 'combat-attackers') {
          move = 'combat-attackers-commit';
        } else if (decision.kind === 'combat-blockers') {
          move = 'combat-blockers-commit';
        }
        move ??= decision.options.find((o) => o.text === 'Pass priority')?.id;
        if (move === undefined) throw new Error(`Unhandled decision\n${trace.join('\n')}`);
        const advanced = await session.submit(move);
        if (!advanced.ok) throw new Error(`${advanced.error.message}\n${trace.join('\n')}`);
        session = advanced.session;
      }
      const view = session.view;
      expect(cast, trace.join('\n')).toBe(true);
      expect(view.seats[1].battlefield.map((card) => card.name)).toContain(HUNTER);
      // One of the two Human tokens was exiled by Fiend Hunter and has ceased to exist.
      expect(view.seats[0].battlefield.filter((card) => card.characteristics?.token === true)).toHaveLength(
        1,
      );
      expect(view.turn.number, trace.slice(-10).join('\n')).toBeGreaterThanOrEqual(6);
      const skipped = session.events.filter((event) => event.type === 'Engine simulation skipped');
      expect(skipped.length).toBeGreaterThan(0);
      expect(skipped[0]?.text).toContain(`${HUNTER} remembers Human Token`);
    } finally {
      await session?.close();
      await backend.shutdown?.();
    }
  }, 240_000);
});
