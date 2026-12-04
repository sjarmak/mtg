/** Real stack instances, including a response to an ETB trigger and chosen modal effects. */
import { expect, it } from 'vitest';
import type { ObservedSession, SessionSpec } from '@mtg/engine';
import { perSeat } from '@mtg/engine';
import { installedForgeScenarioBackend } from '../src/observed/installed';

const forgeIt = process.env['MTG_REQUIRE_FORGE_BRIDGE'] === '1' ? it : it.skip;
const spec: SessionSpec = {
  content: { kind: 'printed', format: 'legacy-cube-2021-08' },
  seats: perSeat(
    [0, 1].map((seat) => ({
      name: `Seat ${seat}`,
      controller: 'local' as const,
      deck: { name: 'Stack detail', cards: [{ name: 'Plains', count: 40 }] },
    })),
  ),
  seed: 'stack-detail-v1',
  maximumTurns: 10,
};

for (const subject of ['Flickerwisp', 'Prismari Command'] as const) {
  forgeIt(
    `reports authoritative stack detail for ${subject}`,
    async () => {
      const backend = installedForgeScenarioBackend(
        {
          schemaVersion: 1,
          active: 0,
          phase: 'MAIN1',
          seats: [
            {
              life: 20,
              hand: [subject],
              library: ['Plains', 'Plains', 'Plains'],
              graveyard: [],
              battlefield: ['Plains', 'Plains', 'Plains', 'Volcanic Island', 'Mountain', 'Mother of Runes'],
            },
            {
              life: 20,
              hand: [],
              library: ['Plains', 'Plains'],
              graveyard: [],
              battlefield: ['Grizzly Bears'],
            },
          ],
        },
        {
          timeoutMs: 180_000,
        },
      );
      if (backend === null) throw new Error('Installed Forge required');
      let session: ObservedSession | undefined;
      let cast = false;
      let responded = false;
      let modes = 0;
      let targetPicks = 0;
      const trace: string[] = [];
      try {
        const opened = await backend.open(spec);
        if (!opened.ok) throw new Error(opened.error.message);
        session = opened.session;
        for (let count = 0; count < 120; count += 1) {
          const decision = session.decision;
          if (decision === null) throw new Error(`No decision: ${session.status}\n${trace.join('\n')}`);
          trace.push(
            `${decision.kind}: ${decision.options.map((option) => `${option.id}=${option.text}`).join(' | ')}`,
          );
          const mother = session.view.seats[0]?.battlefield.find(
            (object) => object.name === 'Mother of Runes',
          );
          const trigger = session.view.stack.find(
            (object) => object.name === 'Flickerwisp' && object.stackItem?.kind === 'triggered',
          );
          if (
            subject === 'Flickerwisp' &&
            responded &&
            session.view.stack.length === 2 &&
            decision.kind === 'priority'
          ) {
            expect(trigger?.stackItem?.targets).toEqual([{ kind: 'object', oid: mother?.oid }]);
            const response = session.view.stack[1];
            expect(response?.stackItem).toMatchObject({
              kind: 'activated',
              targets: [{ kind: 'object', oid: mother?.oid }],
            });
            expect(response?.stackItem?.id).not.toBe(trigger?.stackItem?.id);
            expect(trigger?.stackItem?.description).toContain('exile another target permanent');
            return;
          }
          if (
            subject === 'Prismari Command' &&
            modes === 2 &&
            session.view.stack.length === 1 &&
            decision.kind === 'priority'
          ) {
            const detail = session.view.stack[0]?.stackItem;
            expect(detail?.kind).toBe('spell');
            expect(detail?.modes).toHaveLength(2);
            expect(detail?.modes.join(' ')).toContain('2 damage');
            expect(detail?.modes.join(' ')).toContain('Treasure');
            expect(detail?.targets).toEqual([
              { kind: 'player', seat: 1 },
              { kind: 'player', seat: 0 },
            ]);
            return;
          }
          let move: string | undefined;
          if (decision.kind === 'priority') {
            if (!cast) {
              move = decision.options.find((option) => option.text.startsWith(`${subject}:`))?.id;
              cast ||= move !== undefined;
            } else if (
              subject === 'Flickerwisp' &&
              !responded &&
              session.view.stack.some((object) => object.name === 'Flickerwisp') &&
              session.view.seats[0]?.battlefield.some((object) => object.name === 'Flickerwisp')
            ) {
              move = decision.options.find((option) => option.text.startsWith('Mother of Runes:'))?.id;
              responded ||= move !== undefined;
            }
            move ??= decision.options.find((option) => option.text === 'Pass priority')?.id;
          } else if (decision.kind === 'mana-payment') {
            move = decision.options.find((option) => option.id.startsWith('mana-source-'))?.id;
          } else if (decision.kind === 'mode-selection') {
            move = decision.options.find((option) =>
              option.text.includes(modes === 0 ? 'deals 2 damage' : 'creates a Treasure'),
            )?.id;
            if (move !== undefined) modes += 1;
          } else if (
            decision.kind === 'target-selection' ||
            decision.kind === 'repeatable-target-selection'
          ) {
            move = decision.options.find((option) =>
              subject === 'Flickerwisp'
                ? option.targets.some((target) => target.oid === mother?.oid)
                : option.id === (targetPicks === 0 ? 'target-player-1' : 'target-player-0'),
            )?.id;
            if (move !== undefined) targetPicks += 1;
          } else {
            move = decision.options.find(
              (option) =>
                option.text === 'Play first' ||
                option.text === 'Keep this hand' ||
                option.id === 'confirm-trigger-yes',
            )?.id;
          }
          if (move === undefined) throw new Error(`No scripted move:\n${trace.join('\n')}`);
          const result = await session.submit(move);
          if (!result.ok) throw new Error(result.error.message);
          session = result.session;
        }
        throw new Error(`No stack window:\n${trace.join('\n')}`);
      } finally {
        await session?.close();
        await backend.shutdown?.();
      }
    },
    180_000,
  );
}
