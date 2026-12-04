// Kept apart from bridge-momir.integration.test.ts, whose every test is one of Momir Basic's
// admission match probes: the probe runner runs whole files and refuses an unreviewed test.
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { ObservedSession, SessionSpec } from '@mtg/engine';
import { MOMIR_RULES } from '@mtg/engine';
import { compileInstalledForgeBridge } from '../src/observed/installed';
import { snapshotForgeScenarioBackend } from './support/snapshot-backend';

const required = process.env['MTG_REQUIRE_FORGE_BRIDGE'] === '1';
const forgeIt = required ? it : it.skip;
let compiled: ReturnType<typeof compileInstalledForgeBridge> | undefined;
beforeAll(() => {
  if (required && process.env['MTG_FORGE_TEST_SNAPSHOT'] === undefined)
    compiled = compileInstalledForgeBridge();
});
afterAll(() => compiled?.dispose());

const cards = ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'].map((name) => ({ name, count: 12 }));

function momirTable(
  controllers: readonly ['local' | 'engine', 'local' | 'engine'],
  seed: string,
): SessionSpec {
  return {
    content: { kind: 'printed', format: 'momir-basic' },
    seats: [
      { name: 'Pilot 0', controller: controllers[0], deck: { name: 'momir-0', cards } },
      { name: 'Pilot 1', controller: controllers[1], deck: { name: 'momir-1', cards } },
    ],
    seed,
    maximumTurns: 10,
    rules: MOMIR_RULES,
  };
}

// mtg-lab #338: Dawnglade Regent makes its controller the monarch, and Forge keeps
// the monarch as an effect card in the command zone beside the avatar. An effect
// card has no CardRules, so reading the avatars through getRules() threw on the
// first projection after the trigger resolved and the live game never moved again.
forgeIt(
  'keeps projecting a Momir table after a seat becomes the monarch',
  async () => {
    const seat = { life: 24, hand: [], library: Array<string>(20).fill('Forest'), graveyard: [] };
    const backend = await snapshotForgeScenarioBackend(
      {
        schemaVersion: 1,
        active: 0,
        phase: 'MAIN1',
        seats: [
          {
            ...seat,
            hand: ['Dawnglade Regent'],
            battlefield: Array<string>(7).fill('Forest'),
          },
          { ...seat, battlefield: [] },
        ],
      },
      { timeoutMs: 180_000, ...(compiled ? { compiledBridgeClasses: compiled.classDirectory } : {}) },
    );
    if (backend === null) throw new Error('Installed Forge required');
    let session: ObservedSession | undefined;
    const trace: string[] = [];
    try {
      const opened = await backend.open(momirTable(['local', 'local'], 'momir-monarch-338'));
      if (!opened.ok) throw new Error(opened.error.message);
      session = opened.session;
      let cast = false;
      for (let step = 0; step < 60 && session.status === 'awaiting'; step += 1) {
        const decision = session.decision;
        if (decision === null) throw new Error('Momir monarch witness stopped without a decision');
        trace.push(`${session.view.turn.step} seat=${String(decision.seat)} ${decision.kind}`);
        const regent = session.view.seats[0].battlefield.find((card) => card.name === 'Dawnglade Regent');
        if (regent !== undefined && session.view.stack.length === 0) break;
        let move: string | undefined;
        if (decision.kind === 'priority') {
          const castRegent: string | undefined = cast
            ? undefined
            : decision.options.find((option) => option.text.startsWith('Dawnglade Regent'))?.id;
          cast ||= castRegent !== undefined;
          move = castRegent ?? decision.options.find((option) => option.text === 'Pass priority')?.id;
        } else if (decision.kind === 'mana-payment') {
          move = decision.options.find((option) => option.id.startsWith('mana-source-'))?.id;
        }
        move ??= decision.options[0]?.id;
        if (move === undefined) throw new Error(`Momir monarch witness cannot answer ${decision.kind}`);
        const advanced = await session.submit(move);
        if (!advanced.ok) throw new Error(`${advanced.error.message}\n${trace.join('\n')}`);
        session = advanced.session;
      }
      expect(cast).toBe(true);
      expect(session.view.seats[0].battlefield.map((card) => card.name)).toContain('Dawnglade Regent');
      expect(session.view.stack).toEqual([]);
      expect(session.status).toBe('awaiting');
      // The monarch effect card is not an avatar and is not drawn as one.
      for (const view of session.view.seats)
        expect(view.avatars?.every((avatar) => avatar.name.endsWith('Avatar'))).toBe(true);
    } finally {
      try {
        await session?.close();
      } finally {
        await backend.shutdown?.();
      }
    }
  },
  240_000,
);
