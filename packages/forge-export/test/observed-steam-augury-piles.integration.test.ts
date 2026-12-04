/** Steam Augury's opponent chooses exact revealed objects for the caster, not for themselves. */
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
  content: { kind: 'printed', format: 'ths' },
  seats: [seat('First'), seat('Second')],
  seed: 'steam-augury-exact-piles-379',
  maximumTurns: 4,
};

for (const [caster, library, partitionSize] of [
  [1, ['Island', 'Negate', 'Murder', 'Island', 'Divination', 'Swamp'], 1],
  [0, ['Island', 'Negate', 'Murder'], 0],
] as const) {
  forgeIt(
    `gives seat ${caster} the opponent-selected ${partitionSize}-card pile from a ${library.length}-card library`,
    async () => {
      const setup = [0, 1].map((index) =>
        index === caster
          ? {
              life: 20,
              hand: ['Steam Augury'],
              battlefield: ['Island', 'Island', 'Mountain', 'Mountain'],
              library,
              graveyard: [],
            }
          : { life: 20, hand: [], battlefield: [], library: ['Mountain', 'Mountain'], graveyard: [] },
      );
      const backend = installedForgeScenarioBackend({
        schemaVersion: 1,
        active: caster,
        phase: 'MAIN1',
        seats: [setup[0]!, setup[1]!],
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
          const pilot = session.view.seats[caster];
          if (selected !== undefined) {
            expect(pilot.hand?.map((card) => card.oid).sort()).toEqual([...selected].sort());
            expect(
              pilot.graveyard
                .filter((card) => card.name !== 'Steam Augury')
                .map((card) => card.oid)
                .sort(),
            ).toEqual([...rejected].sort());
            expect(pilot.graveyard.filter((card) => card.name === 'Steam Augury')).toHaveLength(1);
            expect(pilot.librarySize).toBe(Math.max(0, library.length - 5));
            expect(session.view.seats[1 - caster]!.handSize).toBe(0);
            resolved = true;
            break;
          }
          const decision = session.decision!;
          let move: MoveId | undefined;
          if (decision.kind === 'card-selection') {
            expect(decision.seat).toBe(caster);
            const options = decision.options.filter((option) => option.targets.length === 1);
            if (candidates.length === 0) candidates = options.map((option) => option.targets[0]!.oid);
            if (partition.length < partitionSize) {
              const next = options.find((option) => option.targets[0]!.name === 'Island')!;
              partition.push(next.targets[0]!.oid);
              move = next.id;
            } else move = decision.options.find((option) => option.id === 'card-selection-done')!.id;
          } else if (decision.kind === 'choose-pile') {
            expect(decision.seat).toBe(1 - caster);
            const targets = decision.options.flatMap((option) => option.targets);
            expect(targets).toHaveLength(Math.min(5, library.length));
            expect(targets.map((target) => target.oid).sort()).toEqual([...candidates].sort());
            expect(targets.every((target) => target.object?.controller === caster)).toBe(true);
            expect(
              decision.options
                .find((option) => option.id === 'choose-opponent-pile-first')
                ?.targets.map((target) => target.oid),
            ).toEqual(partition);
            const choice = strongestForgeObservedPolicy.choose({
              seat: decision.seat,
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
            // The land-only (or empty) first pile is cheaper than the spells in the second pile.
            expect(selected).toEqual(partition);
            rejected = candidates.filter((oid) => !selected!.includes(oid));
            expect((await session.submit('choose-opponent-pile-invented')).ok).toBe(false);
          } else {
            move = decision.options.find((option) => option.text.startsWith('Steam Augury:'))?.id;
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
