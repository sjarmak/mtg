/** Sphinx's revealed library piles carry exact objects through the bridge, not source targets. */
import { expect, it } from 'vitest';
import type { MoveId, ObservedSession, SessionSpec } from '@mtg/engine';
import { installedForgeScenarioBackend } from '../src/observed/installed';
import { strongestForgeObservedPolicy } from '../src/observed/policy';

const forgeIt = process.env['MTG_REQUIRE_FORGE_BRIDGE'] === '1' ? it : it.skip;
const seat = (name: string) => ({
  name,
  controller: 'local' as const,
  deck: { name: 'setup', cards: [{ name: 'Island', count: 60 }] },
});
const table: SessionSpec = {
  content: { kind: 'printed', format: 'm13' },
  seats: [seat('Caster'), seat('Separator')],
  seed: 'sphinx-exact-piles-379',
  maximumTurns: 4,
};

for (const [library, partitionSize] of [
  [['Island', 'Negate', 'Murder', 'Island', 'Divination', 'Swamp'], 2],
  [['Island', 'Negate', 'Murder'], 0],
] as const) {
  forgeIt(
    `resolves Sphinx's ${library.length}-card library with a ${partitionSize}-card first pile`,
    async () => {
      const backend = installedForgeScenarioBackend({
        schemaVersion: 1,
        active: 0,
        phase: 'MAIN1',
        seats: [
          {
            life: 20,
            hand: ['Sphinx of Uthuun'],
            battlefield: Array<string>(7).fill('Island'),
            library,
            graveyard: [],
          },
          { life: 20, hand: [], battlefield: [], library: ['Mountain', 'Mountain'], graveyard: [] },
        ],
      });
      if (backend === null) throw new Error('Installed Forge required');
      let session: ObservedSession | undefined;
      let candidates: readonly string[] = [];
      const partition: string[] = [];
      let selected: readonly string[] | undefined;
      let rejected: readonly string[] = [];
      let resolved = false;
      try {
        const opened = await backend.open(table);
        if (!opened.ok) throw new Error(opened.error.message);
        session = opened.session;
        for (let steps = 0; steps < 80 && session.status === 'awaiting'; steps += 1) {
          const pilot = session.view.seats[0];
          if (selected !== undefined) {
            expect(pilot.hand?.map((card) => card.oid).sort()).toEqual([...selected].sort());
            expect(pilot.graveyard.map((card) => card.oid).sort()).toEqual([...rejected].sort());
            expect(pilot.librarySize).toBe(Math.max(0, library.length - 5));
            resolved = true;
            break;
          }
          const decision = session.decision!;
          let move: MoveId | undefined;
          if (decision.kind === 'card-selection') {
            expect(decision.seat).toBe(1);
            const options = decision.options.filter((option) => option.targets.length === 1);
            if (candidates.length === 0) candidates = options.map((option) => option.targets[0]!.oid);
            if (partition.length < partitionSize) {
              const next = options.find((option) => !partition.includes(option.targets[0]!.oid))!;
              partition.push(next.targets[0]!.oid);
              move = next.id;
            } else move = decision.options.find((option) => option.id === 'card-selection-done')!.id;
          } else if (decision.kind === 'choose-pile') {
            expect(candidates).toHaveLength(Math.min(5, library.length));
            const first = decision.options.find((option) => option.id === 'choose-pile-first')!;
            expect(first?.targets.map((target) => target.oid)).toEqual(partition);
            const targets = decision.options.flatMap((option) => option.targets);
            expect(targets.map((target) => target.oid).sort()).toEqual([...candidates].sort());
            expect(targets.every((target) => target.object?.oid === target.oid)).toBe(true);
            const choice = strongestForgeObservedPolicy.choose({
              seat: 0,
              view: session.view,
              decision,
              play: session.play,
            });
            expect(choice.status).toBe('chosen');
            if (choice.status !== 'chosen') throw new Error('Policy could not choose a pile');
            move = choice.move;
            selected = decision.options
              .find((option) => option.id === move)!
              .targets.map((target) => target.oid);
            rejected = candidates.filter((oid) => !selected!.includes(oid));
            expect((await session.submit('choose-pile-invented')).ok).toBe(false);
          } else {
            move = decision.options.find((option) => option.text.startsWith('Sphinx of Uthuun:'))?.id;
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
