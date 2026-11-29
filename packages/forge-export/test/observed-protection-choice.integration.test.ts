/** An indexed protection answer must resume the spell and reach its following scry. */
import { expect, it } from 'vitest';
import type { ObservedSession, SessionSpec } from '@mtg/engine';
import { installedForgeScenarioBackend } from '../src/observed/installed';
import { strongestForgeObservedPolicy } from '../src/observed/policy';
import { reviewedForgeActions } from '../src/observed/reviewed-actions';

const forgeIt = process.env['MTG_REQUIRE_FORGE_BRIDGE'] === '1' ? it : it.skip;

forgeIt(
  'resolves Gods Willing through the reviewed protection choice and subsequent scry',
  async () => {
    const backend = installedForgeScenarioBackend({
      schemaVersion: 1,
      active: 0,
      phase: 'MAIN1',
      seats: [
        {
          life: 20,
          hand: ['Gods Willing'],
          battlefield: ['Plains', 'Favored Hoplite'],
          library: ['Forest', 'Plains', 'Forest'],
          graveyard: [],
        },
        { life: 20, hand: [], battlefield: [], library: ['Island', 'Island'], graveyard: [] },
      ],
    });
    if (backend === null) throw new Error('Installed Forge required');
    const table: SessionSpec = {
      content: { kind: 'printed', format: 'bng' },
      seats: [
        {
          name: 'Caster',
          controller: 'local',
          deck: { name: 'setup', cards: [{ name: 'Plains', count: 60 }] },
        },
        {
          name: 'Opponent',
          controller: 'engine',
          deck: { name: 'setup', cards: [{ name: 'Island', count: 60 }] },
        },
      ],
      seed: 'protection-choice-382',
      maximumTurns: 3,
    };
    let session: ObservedSession | undefined;
    let protection = false;
    let scry = false;
    let resolved = false;
    let cast = false;
    try {
      const opened = await backend.open(table);
      if (!opened.ok) throw new Error(opened.error.message);
      session = opened.session;
      for (let steps = 0; steps < 60 && session.status === 'awaiting'; steps += 1) {
        const decision = session.decision!;
        if (protection && scry && session.view.stack.length === 0) {
          expect(session.view.seats[0].graveyard.map((card) => card.name)).toContain('Gods Willing');
          expect(
            session.view.seats[0].battlefield.find((card) => card.name === 'Favored Hoplite')?.counters,
          ).toMatchObject({ P1P1: 1 });
          resolved = true;
          break;
        }
        let move: string | undefined;
        if (decision.kind === 'priority') {
          move = !cast
            ? decision.options.find((option) => option.text.startsWith('Gods Willing:'))?.id
            : undefined;
          if (move !== undefined) cast = true;
          move ??= decision.options.find((option) => option.text === 'Pass priority')?.id;
        } else if (decision.kind === 'target-selection') {
          move = decision.options.find((option) =>
            option.targets.some((target) => target.name === 'Favored Hoplite'),
          )?.id;
        } else if (decision.kind === 'protection-choice') {
          expect(decision.options.map((option) => option.id)).toEqual(
            [0, 1, 2, 3, 4].map((index) => `protection-choice-${String(index)}`),
          );
          expect(reviewedForgeActions(decision)).toHaveLength(5);
          expect((await session.submit('protection-choice-invented')).ok).toBe(false);
          const choice = strongestForgeObservedPolicy.choose({
            seat: 0,
            view: session.view,
            decision,
            play: session.play,
          });
          expect(choice).toEqual({
            status: 'chosen',
            move: 'protection-choice-0',
            family: 'protection-choice',
          });
          if (choice.status !== 'chosen') throw new Error('Protection choice unsupported');
          move = choice.move;
          protection = true;
        } else {
          scry ||= decision.kind === 'scry-move' || decision.kind === 'scry-keep';
          const choice = strongestForgeObservedPolicy.choose({
            seat: 0,
            view: session.view,
            decision,
            play: session.play,
          });
          if (choice.status === 'chosen') move = choice.move;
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
