/** Token-copy failures in Forge's disposable land-play lookahead (#406, #407). */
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

const cases = [
  {
    label: 'a token copy with an ETB keyword',
    land: 'Island',
    battlefield: ['Sage of Fables'],
    hand: ['Quasiduplicate'],
    token: 'Sage of Fables',
  },
  {
    label: 'an attack trigger that copies a new token',
    land: 'Mountain',
    battlefield: ['Redoubled Stormsinger', 'Krenko, Tin Street Kingpin'],
    hand: [],
    token: 'Goblin Token',
  },
] as const;

describe.skipIf(!required)('token-copy land lookahead', () => {
  it.each(cases)(
    'keeps playing with $label',
    async ({ land, battlefield, hand, token }) => {
      if (!compiled && process.env['MTG_FORGE_TEST_SNAPSHOT'] === undefined)
        throw new Error('Installed Forge required');
      const backend = await snapshotForgeScenarioBackend(
        {
          schemaVersion: 1,
          active: 1,
          phase: 'MAIN1',
          seats: [
            {
              life: 100,
              hand: [],
              library: Array<string>(20).fill('Plains'),
              battlefield: [],
              graveyard: [],
            },
            {
              life: 20,
              hand: [land, ...hand],
              library: Array<string>(20).fill(land),
              battlefield: [land, land, land, ...battlefield],
              graveyard: [],
            },
          ],
        },
        {
          ...(compiled ? { compiledBridgeClasses: compiled.classDirectory } : {}),
          diagnosticCardNames: ['Plains', land, ...battlefield, ...hand],
        },
      );
      if (backend === null) throw new Error('Installed Forge required');
      const table: SessionSpec = {
        content: { kind: 'printed', format: 'commander-precons' },
        seats: [
          {
            name: 'Local',
            controller: 'local',
            deck: { name: 'local', cards: [{ name: 'Plains', count: 60 }] },
          },
          {
            name: 'Engine',
            controller: 'engine',
            deck: { name: 'engine', cards: [{ name: land, count: 60 }] },
          },
        ],
        seed: `token-copy-land-${token}`,
        maximumTurns: 8,
      };
      let session: ObservedSession | undefined;
      let sawToken = false;
      let sawAttack = false;
      try {
        const opened = await backend.open(table);
        if (!opened.ok) throw new Error(opened.error.message);
        session = opened.session;
        for (let index = 0; index < 250 && session.status === 'awaiting'; index += 1) {
          sawToken ||= session.view.seats[1].battlefield.some(
            (card) => card.name === token && card.characteristics?.token === true,
          );
          sawAttack ||= session.view.seats[0].life < 100;
          if (session.view.turn.number >= 6) break;
          const decision = session.decision;
          if (decision === null) throw new Error('Missing decision');
          const move =
            decision.kind === 'combat-blockers'
              ? 'combat-blockers-commit'
              : decision.options.find((option) => option.text === 'Pass priority')?.id;
          if (move === undefined) throw new Error(`Unhandled ${decision.kind}: ${decision.prompt}`);
          const advanced = await session.submit(move);
          if (!advanced.ok) throw new Error(advanced.error.message);
          session = advanced.session;
        }
        expect(sawToken).toBe(true);
        expect(sawAttack).toBe(true);
        expect(session.view.turn.number).toBeGreaterThanOrEqual(6);
        expect(session.view.seats[1].battlefield.filter((card) => card.name === land).length).toBeGreaterThan(
          4,
        );
      } finally {
        await session?.close();
        await backend.shutdown?.();
      }
    },
    180_000,
  );
});
