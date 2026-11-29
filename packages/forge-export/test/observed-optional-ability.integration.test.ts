/** An optional casting-ability menu can return to priority without casting the card. */
import { expect, it } from 'vitest';
import type { ObservedSession, SessionSpec } from '@mtg/engine';
import { installedForgeScenarioBackend } from '../src/observed/installed';
import { strongestForgeObservedPolicy } from '../src/observed/policy';

const forgeIt = process.env['MTG_REQUIRE_FORGE_BRIDGE'] === '1' ? it : it.skip;

forgeIt(
  'declines Silvergill Adept alternate casting costs through the exact optional menu',
  async () => {
    const backend = installedForgeScenarioBackend({
      schemaVersion: 1,
      active: 0,
      phase: 'MAIN1',
      seats: [
        {
          life: 20,
          hand: ['Silvergill Adept', 'Silvergill Adept'],
          battlefield: ['Island', 'Island', 'Island', 'Island', 'Island'],
          library: ['Island', 'Island'],
          graveyard: [],
        },
        { life: 20, hand: [], battlefield: [], library: ['Island', 'Island'], graveyard: [] },
      ],
    });
    if (backend === null) throw new Error('Installed Forge required');
    const seat = (name: string) => ({
      name,
      controller: 'local' as const,
      deck: { name: 'setup', cards: [{ name: 'Island', count: 60 }] },
    });
    const table: SessionSpec = {
      content: { kind: 'printed', format: 'lrw' },
      seats: [seat('Caster'), seat('Opponent')],
      seed: 'optional-ability-384',
      maximumTurns: 3,
    };
    let session: ObservedSession | undefined;
    let declined = false;
    try {
      const opened = await backend.open(table);
      if (!opened.ok) throw new Error(opened.error.message);
      session = opened.session;
      for (let steps = 0; steps < 30 && session.status === 'awaiting'; steps += 1) {
        const decision = session.decision!;
        const choice = strongestForgeObservedPolicy.choose({
          seat: decision.seat,
          view: session.view,
          decision,
          play: session.play,
        });
        if (decision.kind === 'ability-selection') {
          expect(decision.options).toHaveLength(3);
          expect(choice).toMatchObject({ status: 'chosen', move: 'ability-selection-done' });
          if (choice.status !== 'chosen') throw new Error('Optional menu was not recognized');
          const hand = session.view.seats[0].hand;
          const advanced = await session.submit(choice.move);
          if (!advanced.ok) throw new Error(advanced.error.message);
          session = advanced.session;
          expect(session.decision?.kind).toBe('priority');
          expect(session.view.seats[0].hand).toEqual(hand);
          expect(session.view.stack).toEqual([]);
          declined = true;
          break;
        }
        const cast = decision.options.find((option) => option.text.startsWith('Silvergill Adept:'));
        if (choice.status !== 'chosen') throw new Error(`Unhandled ${decision.kind}`);
        const advanced = await session.submit(cast?.id ?? choice.move);
        if (!advanced.ok) throw new Error(advanced.error.message);
        session = advanced.session;
      }
      expect(declined).toBe(true);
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
