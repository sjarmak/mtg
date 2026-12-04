/** Descendants' Path offers the revealed creature, never an unqualified confirmation. */
import { expect, it } from 'vitest';
import type { ObservedSession, SessionSpec } from '@mtg/engine';
import { installedForgeDiagnosticScenarioBackend } from '../src/observed/installed';
import { strongestForgeObservedPolicy } from '../src/observed/policy';

const forgeIt = process.env['MTG_REQUIRE_FORGE_BRIDGE'] === '1' ? it : it.skip;

for (const accept of [true, false]) {
  forgeIt(
    `Descendants' Path ${accept ? 'casts' : 'bottoms'} the exact revealed creature`,
    async () => {
      const table: SessionSpec = {
        content: { kind: 'printed', format: 'avr' },
        seats: [
          {
            name: 'Caster',
            controller: 'local',
            deck: { name: 'setup', cards: [{ name: 'Forest', count: 60 }] },
          },
          {
            name: 'Opponent',
            controller: 'engine',
            deck: { name: 'setup', cards: [{ name: 'Forest', count: 60 }] },
          },
        ],
        seed: 'revealed-library-cast-383',
        maximumTurns: 4,
      };
      const backend = installedForgeDiagnosticScenarioBackend(
        {
          schemaVersion: 1,
          active: 0,
          phase: 'MAIN1',
          seats: [
            {
              life: 20,
              hand: [],
              battlefield: ["Descendants' Path", 'Goldnight Commander'],
              library: ['Devout Chaplain', 'Forest', 'Plains', 'Forest'],
              graveyard: [],
            },
            { life: 20, hand: [], battlefield: [], library: ['Forest', 'Forest', 'Forest'], graveyard: [] },
          ],
        },
        new Set(["Descendants' Path", 'Goldnight Commander', 'Devout Chaplain', 'Forest', 'Plains']),
      );
      if (backend === null) throw new Error('Installed Forge required');
      let session: ObservedSession | undefined;
      let revealed: string | undefined;
      let resolved = false;
      try {
        const opened = await backend.open(table);
        if (!opened.ok) throw new Error(opened.error.message);
        session = opened.session;
        for (let steps = 0; steps < 100 && session.status === 'awaiting'; steps += 1) {
          const pilot = session.view.seats[0];
          if (
            revealed !== undefined &&
            session.view.turn.active === 0 &&
            session.view.turn.step === 'MAIN1'
          ) {
            expect(pilot.battlefield.some((card) => card.oid === revealed)).toBe(accept);
            expect(pilot.hand?.map((card) => card.name)).toEqual(['Forest']);
            expect(pilot.librarySize).toBe(accept ? 2 : 3);
            expect(pilot.graveyard).toEqual([]);
            expect(pilot.exile).toEqual([]);
            resolved = true;
            break;
          }
          const decision = session.decision!;
          let move: string | undefined;
          if (decision.kind.startsWith('confirm-')) {
            expect(decision.kind).toBe('confirm-revealed-library-free-cast');
            const targets = decision.options[0]!.targets;
            expect(targets.map((target) => target.name)).toEqual(['Devout Chaplain', "Descendants' Path"]);
            expect(targets.every((target) => target.object?.oid === target.oid)).toBe(true);
            revealed = targets[0]!.oid;
            const choice = strongestForgeObservedPolicy.choose({
              seat: 0,
              view: session.view,
              decision,
              play: session.play,
            });
            expect(choice).toMatchObject({
              status: 'chosen',
              move: 'confirm-revealed-library-free-cast-yes',
            });
            expect((await session.submit('confirm-revealed-library-free-cast-invented')).ok).toBe(false);
            move = `confirm-revealed-library-free-cast-${accept ? 'yes' : 'no'}`;
          } else if (decision.kind === 'priority') {
            move = decision.options.find((option) => option.text === 'Pass priority')?.id;
          } else if (decision.kind === 'combat-attackers') {
            move = decision.options.find((option) => option.id === 'combat-attackers-commit')?.id;
          } else {
            throw new Error(`Unhandled decision ${JSON.stringify(decision)}`);
          }
          if (move === undefined) throw new Error(`No move for ${JSON.stringify(decision)}`);
          const advanced = await session.submit(move);
          if (!advanced.ok) throw new Error(advanced.error.message);
          session = advanced.session;
        }
        expect(resolved).toBe(true);
      } finally {
        try {
          await session?.close();
        } finally {
          await backend.shutdown?.();
        }
      }
    },
    90_000,
  );
}
