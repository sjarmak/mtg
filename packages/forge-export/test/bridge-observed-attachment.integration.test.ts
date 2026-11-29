/**
 * Issue 342: `ObjectView.attachedTo`, the Forge arm.
 *
 * A Forge table drew a Pacifism cast on the other seat's creature in its
 * caster's own row, because the bridge never said what an Aura enchants. The
 * witness casts Pacifism on the opponent's Wind Drake and Holy Strength
 * on its own Silvercoat Lion through the real Aura targeting, asserts each Aura
 * names its host in the projected view while the host stays with its own
 * controller, then destroys the Drake and asserts the Pacifism is gone
 * from the battlefield while the Holy Strength still names the Lion.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ObjectView, ObservedSession, SessionSpec } from '@mtg/engine';
import { compileInstalledForgeBridge } from '../src/observed/installed';
import { snapshotForgeScenarioBackend } from './support/snapshot-backend';

const required = process.env['MTG_REQUIRE_FORGE_BRIDGE'] === '1';
let compiled: ReturnType<typeof compileInstalledForgeBridge>;

beforeAll(() => {
  if (required && process.env['MTG_FORGE_TEST_SNAPSHOT'] === undefined)
    compiled = compileInstalledForgeBridge();
});
afterAll(() => compiled?.dispose());

const THEIR_AURA = 'Pacifism';
const OWN_AURA = 'Holy Strength';
const REMOVAL = 'Doom Blade';
const THEIR_CREATURE = 'Wind Drake';
const OWN_CREATURE = 'Silvercoat Lion';

const table: SessionSpec = {
  content: { kind: 'printed', format: 'm10' },
  seats: [
    {
      name: 'Seat zero',
      controller: 'local',
      deck: { name: 'zero', cards: [{ name: 'Plains', count: 60 }] },
    },
    { name: 'Seat one', controller: 'engine', deck: { name: 'one', cards: [{ name: 'Plains', count: 60 }] } },
  ],
  seed: 'observed-attachment-issue-342',
  maximumTurns: 3,
};

function find(session: ObservedSession, seat: 0 | 1, name: string): ObjectView | undefined {
  return session.view.seats[seat].battlefield.find((card) => card.name === name);
}

describe.skipIf(!required)('Forge projects what each Aura on the battlefield is attached to', () => {
  it('names the host on an Aura across controllers and on its own side, and drops it with the host', async () => {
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
            hand: [THEIR_AURA, OWN_AURA, REMOVAL],
            battlefield: ['Plains', 'Plains', 'Plains', 'Swamp', 'Swamp', OWN_CREATURE],
          },
          { ...empty, battlefield: [THEIR_CREATURE] },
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

      const theirs = find(session, 1, THEIR_CREATURE);
      const ours = find(session, 0, OWN_CREATURE);
      if (theirs === undefined || ours === undefined) throw new Error('Scenario creatures missing');
      expect(theirs.attachedTo).toBeUndefined();
      expect(ours.attachedTo).toBeUndefined();

      const casting: string[] = [];
      const spells = [THEIR_AURA, OWN_AURA, REMOVAL];
      let enchanted = false;
      let cleared = false;
      for (let index = 0; index < 200 && session.status === 'awaiting'; index += 1) {
        const decision = session.decision;
        if (decision === null) throw new Error('Missing decision');
        trace.push(
          `${session.view.turn.step} ${decision.kind}: ${decision.options.map((o) => o.text).join(' | ')}`,
        );

        const pacifism = find(session, 0, THEIR_AURA);
        const strength = find(session, 0, OWN_AURA);
        if (!enchanted && pacifism !== undefined && strength !== undefined) {
          // Pacifism is the caster's permanent and names the other seat's creature.
          expect(pacifism.controller, trace.join('\n')).toBe(0);
          expect(pacifism.attachedTo, trace.join('\n')).toBe(theirs.oid);
          expect(strength.attachedTo, trace.join('\n')).toBe(ours.oid);
          expect(find(session, 1, THEIR_CREATURE)?.attachedTo, trace.join('\n')).toBeUndefined();
          enchanted = true;
        }
        if (casting.includes(REMOVAL) && session.view.stack.length === 0 && enchanted) {
          if (find(session, 1, THEIR_CREATURE) === undefined) {
            expect(pacifism, trace.join('\n')).toBeUndefined();
            expect(strength?.attachedTo, trace.join('\n')).toBe(ours.oid);
            cleared = true;
            break;
          }
        }

        const current = casting.at(-1);
        let move: string | undefined;
        if (decision.kind === 'priority') {
          const wanted =
            session.view.stack.length > 0 ? undefined : spells.find((spell) => !casting.includes(spell));
          const ready = wanted === REMOVAL ? enchanted : true;
          const cast =
            wanted === undefined || !ready
              ? undefined
              : decision.options.find((o) => o.text.startsWith(`${wanted}:`));
          if (cast !== undefined && wanted !== undefined) {
            move = cast.id;
            casting.push(wanted);
          } else move = decision.options.find((option) => option.text === 'Pass priority')?.id;
        } else if (decision.kind === 'mana-payment') {
          // Plains pay for the two white Auras so both Swamps are left for Doom Blade.
          const sources = decision.options.filter((option) => option.id.startsWith('mana-source-'));
          move = (
            current === REMOVAL
              ? (sources.find((o) => o.text.includes('Swamp')) ?? sources[0])
              : (sources.find((o) => !o.text.includes('Swamp')) ?? sources[0])
          )?.id;
        } else if (decision.kind === 'combat-attackers') {
          move = 'combat-attackers-commit';
        } else if (decision.kind === 'combat-blockers') {
          move = 'combat-blockers-commit';
        } else {
          const target = current === OWN_AURA ? ours.oid : theirs.oid;
          move = (
            decision.options.find((option) => option.targets.some((t) => t.oid === target)) ??
            decision.options[0]
          )?.id;
        }
        if (move === undefined) throw new Error(`Unhandled decision\n${trace.join('\n')}`);
        const advanced = await session.submit(move);
        if (!advanced.ok) throw new Error(`${advanced.error.message}\n${trace.join('\n')}`);
        session = advanced.session;
      }

      expect(enchanted, trace.join('\n')).toBe(true);
      expect(cleared, trace.join('\n')).toBe(true);
    } finally {
      await session?.close();
      await backend.shutdown?.();
    }
  }, 180_000);
});
