/** A hand-activated source discard pays the source, even when Forge copies the cost part. */
import { expect, it } from 'vitest';
import type { ObservedSession, SessionSpec } from '@mtg/engine';
import { installedForgeScenarioBackend } from '../src/observed/installed';

const forgeIt = process.env['MTG_REQUIRE_FORGE_BRIDGE'] === '1' ? it : it.skip;

for (const [name, bonus, trample] of [
  ['Ghor-Clan Rampager', 4, true],
  ['Rubblebelt Maaka', 3, false],
] as const) {
  forgeIt(
    `pays ${name} bloodrush from hand and pumps only the selected attacker`,
    async () => {
      const backend = installedForgeScenarioBackend({
        schemaVersion: 1,
        active: 0,
        phase: 'MAIN1',
        seats: [
          {
            life: 20,
            hand: [name, 'Mountain'],
            battlefield: ['Mountain', 'Forest', 'Grizzly Bears', 'Runeclaw Bear'],
            library: ['Forest', 'Forest'],
            graveyard: [],
          },
          { life: 20, hand: [], battlefield: [], library: ['Mountain', 'Mountain'], graveyard: [] },
        ],
      });
      if (backend === null) throw new Error('Installed Forge required');
      const seat = (label: string) => ({
        name: label,
        controller: 'local' as const,
        deck: { name: 'setup', cards: [{ name: 'Forest', count: 60 }] },
      });
      const table: SessionSpec = {
        content: { kind: 'printed', format: 'dgm' },
        seats: [seat('Attacker'), seat('Defender')],
        seed: 'bloodrush-source-discard-381',
        maximumTurns: 3,
      };
      let session: ObservedSession | undefined;
      let activated = false;
      let targeted = false;
      let resolved = false;
      try {
        const opened = await backend.open(table);
        if (!opened.ok) throw new Error(opened.error.message);
        session = opened.session;
        for (let steps = 0; steps < 80 && session.status === 'awaiting'; steps += 1) {
          const pilot = session.view.seats[0];
          const bear = pilot.battlefield.find((card) => card.name === 'Grizzly Bears');
          if (targeted && session.view.stack.length === 0 && bear?.power === 2 + bonus) {
            expect(bear.toughness).toBe(2 + bonus);
            expect(bear.attacking).toBe(true);
            expect(bear.keywords ?? []).toEqual(trample ? ['trample'] : []);
            expect(pilot.battlefield.find((card) => card.name === 'Runeclaw Bear')?.power).toBe(2);
            expect(pilot.hand?.map((card) => card.name)).toEqual(['Mountain']);
            expect(pilot.graveyard.map((card) => card.name)).toEqual([name]);
            expect(pilot.battlefield.find((card) => card.name === 'Mountain')?.tapped).toBe(true);
            expect(pilot.battlefield.find((card) => card.name === 'Forest')?.tapped).toBe(trample);
            resolved = true;
            break;
          }
          const decision = session.decision!;
          let move: string | undefined;
          if (decision.kind === 'combat-attackers') {
            move = !bear?.attacking
              ? decision.options.find((option) => option.targets.some((target) => target.oid === bear?.oid))
                  ?.id
              : 'combat-attackers-commit';
          } else if (decision.kind === 'target-selection') {
            expect(
              decision.options.some((option) =>
                option.targets.some((target) => target.name === 'Runeclaw Bear'),
              ),
            ).toBe(false);
            move = decision.options.find((option) =>
              option.targets.some((target) => target.oid === bear?.oid),
            )?.id;
            targeted = true;
          } else if (decision.kind === 'mana-payment') {
            move = decision.options.find((option) => option.id.startsWith('mana-source-'))?.id;
          } else {
            if (!activated && bear?.attacking && decision.seat === 0) {
              move = decision.options.find((option) => option.text.startsWith(`${name}: Bloodrush`))?.id;
              if (move !== undefined) activated = true;
            }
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
