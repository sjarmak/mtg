/** Revealed-hand exile selects a nonland without exposing the remaining hand afterward. */
import { expect, it } from 'vitest';
import type { ObservedSession, SessionSpec } from '@mtg/engine';
import { installedForgeScenarioBackend } from '../src/observed/installed';

const forgeIt = process.env['MTG_REQUIRE_FORGE_BRIDGE'] === '1' ? it : it.skip;

for (const spell of ['Castigate', 'Night Terrors']) {
  forgeIt(
    `${spell} reveals the whole hand and exiles only the chosen nonland`,
    async () => {
      const table: SessionSpec = {
        content: { kind: 'printed', format: 'dis' },
        seats: [
          {
            name: 'Seat 0',
            controller: 'local',
            deck: { name: 'setup', cards: [{ name: 'Swamp', count: 60 }] },
          },
          {
            name: 'Seat 1',
            controller: 'engine',
            deck: { name: 'setup', cards: [{ name: 'Swamp', count: 60 }] },
          },
        ],
        seed: 'revealed-hand-exile-380',
        maximumTurns: 3,
      };
      const backend = installedForgeScenarioBackend({
        schemaVersion: 1,
        active: 0,
        phase: 'MAIN1',
        seats: [
          {
            life: 20,
            hand: [spell],
            battlefield: ['Plains', 'Swamp', 'Swamp'],
            library: ['Swamp', 'Swamp'],
            graveyard: [],
          },
          {
            life: 20,
            hand: ['Forest', 'Giant Growth', 'Grizzly Bears'],
            battlefield: [],
            library: ['Mountain', 'Mountain'],
            graveyard: [],
          },
        ],
      });
      if (backend === null) throw new Error('Installed Forge required');
      let session: ObservedSession | undefined;
      let selected: string | undefined;
      let resolved = false;
      try {
        const opened = await backend.open(table);
        if (!opened.ok) throw new Error(opened.error.message);
        session = opened.session;
        for (let steps = 0; steps < 60 && session.status === 'awaiting'; steps += 1) {
          const opponent = session.view.seats[1];
          if (selected !== undefined) {
            expect(opponent.exile.map((card) => card.oid)).toEqual([selected]);
            expect(opponent.handSize).toBe(2);
            expect(opponent.hand).toBeNull();
            expect(opponent.graveyard).toEqual([]);
            resolved = true;
            break;
          }
          const decision = session.decision!;
          let move: string | undefined;
          if (decision.kind === 'zone-card-selection') {
            expect(decision.seat).toBe(0);
            expect(decision.prompt).toContain('Forest');
            expect(decision.prompt).toContain('Giant Growth');
            expect(decision.prompt).toContain('Grizzly Bears');
            expect(decision.options.map((option) => option.targets[0]?.name).sort()).toEqual([
              'Giant Growth',
              'Grizzly Bears',
            ]);
            const choice = decision.options.find((option) => option.targets[0]?.name === 'Giant Growth')!;
            selected = choice.targets[0]!.oid;
            expect((await session.submit('zone-card-invented')).ok).toBe(false);
            move = choice.id;
          } else if (decision.kind === 'target-selection') {
            move = decision.options.find((option) => option.text.includes('Seat 1'))?.id;
          } else {
            move = decision.options.find((option) => option.text.startsWith(`${spell}:`))?.id;
            move ??= decision.options.find((option) => option.id.startsWith('mana-source-'))?.id;
            move ??= decision.options.find((option) => option.text === 'Pass priority')?.id;
          }
          if (move === undefined) throw new Error(`Unhandled decision ${JSON.stringify(decision)}`);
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
