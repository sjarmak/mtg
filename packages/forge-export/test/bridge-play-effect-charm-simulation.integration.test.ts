/**
 * An engine seat casting a modal spell from a play effect must not end the game (#409).
 *
 * Wildfire Devils exiles an instant or sorcery from a random player's graveyard and offers a
 * copy of it as a free spell. That copy is in no zone, so when Forge's AI weighs a modal copy's
 * modes (CharmAi) with the hybrid one-play safety check, Forge 2.0.14's GameCopier cannot map
 * it ("Couldn't map Abrade"). A Commander game, Mardu Surge vs Chaos Incarnate, ended there.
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

const DEVILS = 'Wildfire Devils';
const MODAL = 'Abrade';

const table: SessionSpec = {
  content: { kind: 'printed', format: 'isd' },
  seats: [
    {
      name: 'Seat zero',
      controller: 'local',
      deck: { name: 'zero', cards: [{ name: 'Mountain', count: 60 }] },
    },
    {
      name: 'Seat one',
      controller: 'engine',
      deck: { name: 'one', cards: [{ name: 'Mountain', count: 60 }] },
    },
  ],
  // This seed's random choice falls on the engine seat when the Devils enter.
  seed: 'play-effect-charm-simulation-v5',
  maximumTurns: 8,
};

describe.skipIf(!required)('a modal spell cast from a play effect', () => {
  it("lets the engine seat weigh Wildfire Devils' copy of Abrade and keep playing", async () => {
    if (!compiled && process.env['MTG_FORGE_TEST_SNAPSHOT'] === undefined)
      throw new Error('Installed Forge required');
    const backend = await snapshotForgeScenarioBackend(
      {
        schemaVersion: 1 as const,
        active: 1 as const,
        phase: 'MAIN1' as const,
        seats: [
          {
            life: 20,
            hand: [],
            library: Array<string>(10).fill('Mountain'),
            battlefield: ['Grizzly Bears', 'Ornithopter'],
            graveyard: [],
          },
          {
            life: 20,
            hand: [DEVILS],
            library: Array<string>(10).fill('Mountain'),
            battlefield: ['Mountain', 'Mountain', 'Mountain', 'Mountain'],
            graveyard: [MODAL],
          },
        ],
      },
      {
        ...(compiled ? { compiledBridgeClasses: compiled.classDirectory } : {}),
        diagnosticCardNames: [DEVILS, MODAL, 'Grizzly Bears', 'Ornithopter', 'Mountain'],
      },
    );
    if (backend === null) throw new Error('Installed Forge required');
    let session: ObservedSession | undefined;
    const trace: string[] = [];
    try {
      const opened = await backend.open(table);
      if (!opened.ok) throw new Error(opened.error.message);
      session = opened.session;
      for (let index = 0; index < 200 && session.status === 'awaiting'; index += 1) {
        const decision = session.decision;
        if (decision === null) throw new Error('Missing decision');
        trace.push(`${session.view.turn.number}/${session.view.turn.step} ${decision.kind}`);
        // Stop at the next turn: a later upkeep trigger may choose this seat instead.
        if (session.view.turn.number >= 2) break;
        let move: string | undefined;
        if (decision.kind === 'combat-attackers') move = 'combat-attackers-commit';
        else if (decision.kind === 'combat-blockers') move = 'combat-blockers-commit';
        move ??= decision.options.find((o) => o.text === 'Pass priority')?.id;
        if (move === undefined) throw new Error(`Unhandled decision\n${trace.join('\n')}`);
        const advanced = await session.submit(move);
        if (!advanced.ok) throw new Error(`${advanced.error.message}\n${trace.join('\n')}`);
        session = advanced.session;
      }
      const [zero, one] = session.view.seats;
      expect(
        one.battlefield.map((card) => card.name),
        trace.join('\n'),
      ).toContain(DEVILS);
      // The Devils' trigger exiled an Abrade, and the engine seat weighed casting its copy.
      const exiled = [...zero.exile, ...one.exile].filter((card) => card.name === MODAL);
      expect(exiled.length, trace.join('\n')).toBeGreaterThan(0);
      expect(session.view.turn.number, trace.slice(-10).join('\n')).toBeGreaterThanOrEqual(2);
    } finally {
      await session?.close();
      await backend.shutdown?.();
    }
  }, 240_000);
});
