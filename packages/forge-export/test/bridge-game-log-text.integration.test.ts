/**
 * The game log of a Forge-backed table, as the bridge words it.
 *
 * Forge writes each card into its log as "Name (id)", the id being its own
 * object number, and writes every seat in the third person, so the page showed
 * `You played Mountain (121)` and `You discards Mountain (122).`. A real game
 * plays a land, taps lands for mana, activates an ability with X, attacks and
 * discards to hand size, and the test reads every sentence the bridge sent.
 */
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

const CREATURE = 'Grizzly Bears';
const X_ABILITY = 'Helix Pinnacle';

const table: SessionSpec = {
  content: { kind: 'printed', format: 'legacy-cube-2021-08' },
  seats: [
    { name: 'You', controller: 'local', deck: { name: 'zero', cards: [{ name: 'Mountain', count: 60 }] } },
    {
      name: 'Forge bot',
      controller: 'engine',
      deck: { name: 'one', cards: [{ name: 'Plains', count: 60 }] },
    },
  ],
  seed: 'game-log-text',
  maximumTurns: 3,
};

describe.skipIf(!required)('Forge game log text', () => {
  it('names cards without object numbers and agrees the verb with You', async () => {
    if (!compiled && process.env['MTG_FORGE_TEST_SNAPSHOT'] === undefined)
      throw new Error('Installed Forge required');
    const empty = {
      life: 20,
      hand: [] as string[],
      library: Array<string>(20).fill('Plains'),
      battlefield: [] as string[],
      graveyard: [] as string[],
    };
    const backend = await snapshotForgeScenarioBackend(
      {
        schemaVersion: 1 as const,
        active: 0 as const,
        phase: 'MAIN1' as const,
        seats: [
          {
            ...empty,
            library: Array<string>(20).fill('Mountain'),
            hand: Array<string>(9).fill('Mountain'),
            battlefield: ['Forest', 'Forest', CREATURE, X_ABILITY],
          },
          empty,
        ],
      },
      compiled ? { compiledBridgeClasses: compiled.classDirectory } : {},
    );
    if (backend === null) throw new Error('Installed Forge required');
    let session: ObservedSession | undefined;
    const trace: string[] = [];
    try {
      const opened = await backend.open(table);
      if (!opened.ok) throw new Error(opened.error.message);
      session = opened.session;
      let played = false;
      let activated = false;
      let attacked = false;
      for (let index = 0; index < 200 && session.status === 'awaiting'; index += 1) {
        const decision = session.decision;
        if (decision === null) throw new Error('Missing decision');
        trace.push(
          `${session.view.turn.step} ${decision.kind} [${decision.seat}]: ${decision.options.map((o) => `${o.id}=${o.text}`).join(' | ')}`,
        );
        if (session.view.turn.number > 1 && decision.seat === 0) break;
        let move: string | undefined;
        if (decision.kind === 'priority' && decision.seat === 0) {
          if (!played) {
            move = decision.options.find((o) => o.text === 'Play Mountain')?.id;
            played = move !== undefined;
          } else if (!activated) {
            move = decision.options.find((o) => o.text.startsWith(`${X_ABILITY}:`))?.id;
            activated = move !== undefined;
          }
        } else if (decision.kind === 'number') {
          move = decision.options.find((o) => o.id === 'number-2')?.id;
        } else if (decision.kind === 'mana-payment') {
          move = decision.options.find((o) => o.id.startsWith('mana-source-'))?.id;
        } else if (decision.kind === 'combat-attackers' && !attacked) {
          move = decision.options.find((o) => o.text.includes(CREATURE))?.id;
          attacked = move !== undefined;
        }
        move ??= decision.options.find(
          (o) =>
            ['Pass priority'].includes(o.text) ||
            ['combat-attackers-commit', 'combat-blockers-commit'].includes(o.id),
        )?.id;
        move ??= decision.options[0]?.id;
        if (move === undefined) throw new Error(`No move\n${trace.join('\n')}`);
        const advanced = await session.submit(move);
        if (!advanced.ok) throw new Error(`${advanced.error.message}\n${trace.join('\n')}`);
        session = advanced.session;
      }
      const texts = session.events.map((event) => event.text);
      const log = texts.join('\n');
      expect(
        texts.filter((text) => /[A-Za-z] \(H?\d+\)/u.test(text)),
        log,
      ).toEqual([]);
      expect(
        texts.filter((text) => /\bYou (discards|puts|has|plays|draws)\b/u.test(text)),
        log,
      ).toEqual([]);
      expect(texts, log).toContain('You played Mountain');
      expect(texts, log).toContain('Forest - {T}: Add {G}.');
      expect(texts, log).toContain(`${X_ABILITY} - You put two tower counters on ${X_ABILITY}. (X=2)`);
      expect(texts, log).toContain(`You assigned ${CREATURE} to attack Forge bot.`);
      expect(texts, log).toContain(`${CREATURE} deals 2 combat damage to Forge bot.`);
      expect(texts, log).toContain('You discard Mountain.');
    } finally {
      await session?.close();
      await backend.shutdown?.();
    }
  }, 180_000);
});
