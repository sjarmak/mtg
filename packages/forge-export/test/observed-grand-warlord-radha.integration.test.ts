/** Installed-Forge witness for Radha's real attack trigger, not an injected mana callback. */
import { expect, it } from 'vitest';
import type { ObservedSession, PlayManaPool } from '@mtg/engine';
import { snapshotForgeScenarioBackend } from './support/snapshot-backend';

const forgeIt = process.env['MTG_REQUIRE_FORGE_BRIDGE'] === '1' ? it : it.skip;
const empty = {
  life: 40,
  hand: [],
  battlefield: [],
  graveyard: [],
  library: Array<string>(20).fill('Mountain'),
};
const zero: PlayManaPool = { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 };

for (const fixture of [
  { seat: 0, colors: ['R', 'R', 'G'], spell: 'Grizzly Bears', remaining: 1 },
  { seat: 1, colors: ['G'], spell: 'Llanowar Elves', remaining: 0 },
] as const) {
  forgeIt(
    `retains and spends Radha's ${fixture.colors.length} attacker mana for seat ${fixture.seat} (#390)`,
    async () => {
      const names = ['Grand Warlord Radha', 'Raging Goblin', 'Wall of Blossoms', fixture.spell, 'Mountain'];
      const attacker = {
        ...empty,
        hand: [fixture.spell],
        // The defender counts as a creature, but cannot contribute to the attack-trigger amount.
        battlefield: [
          'Grand Warlord Radha',
          ...Array<string>(fixture.colors.length - 1).fill('Raging Goblin'),
          'Wall of Blossoms',
        ],
      };
      const backend = await snapshotForgeScenarioBackend(
        {
          schemaVersion: 1,
          active: fixture.seat,
          phase: 'MAIN1',
          seats: fixture.seat === 0 ? [attacker, empty] : [empty, attacker],
        },
        { diagnosticCardNames: names },
      );
      if (backend === null) throw new Error('Required installed Forge is absent');
      const deck = { name: 'radha-trigger', cards: names.map((name) => ({ name, count: 20 })) };
      let session: ObservedSession | undefined;
      const trace: string[] = [];
      try {
        const opened = await backend.open({
          content: { kind: 'printed', format: 'legacy-cube-2021-08' },
          seats: [
            { name: 'Seat 0', controller: fixture.seat === 0 ? 'local' : 'engine', deck },
            { name: 'Seat 1', controller: fixture.seat === 1 ? 'local' : 'engine', deck },
          ],
          seed: `radha-trigger-${fixture.seat}-${fixture.colors.length}`,
          maximumTurns: 5,
        });
        if (!opened.ok) throw new Error(opened.error.message);
        session = opened.session;
        const turn = session.view.turn.number;
        let declared = false;
        let chosen = 0;
        let produced = false;
        let crossedCombat = false;
        let cast = false;
        let spent = false;
        let retainedAtEnd = false;
        let expired = false;
        for (let steps = 0; steps < 160 && session.status === 'awaiting'; steps += 1) {
          const decision = session.decision;
          if (decision === null) throw new Error('Missing Radha decision');
          trace.push(
            `${session.view.turn.number}/${session.view.turn.step} ${decision.seat}/${decision.kind}: ${decision.options.map((option) => option.id).join(',')}`,
          );
          const pool = session.play?.manaPools?.[fixture.seat];
          expect(session.play?.manaPools?.[1 - fixture.seat]).toEqual(zero);
          if (session.view.turn.number > turn) {
            expect(pool).toEqual(zero);
            expired = true;
            break;
          }
          if (chosen === fixture.colors.length && !produced) {
            expect(pool).toEqual({ ...zero, R: fixture.colors.length === 3 ? 2 : 0, G: 1 });
            produced = true;
          }
          if (session.play?.turnStep === 'postcombatMain' && !cast) {
            expect(produced).toBe(true);
            expect(pool).toEqual({ ...zero, R: fixture.colors.length === 3 ? 2 : 0, G: 1 });
            crossedCombat = true;
          }
          if (cast && session.view.stack.some((card) => card.name === fixture.spell)) {
            expect(pool).toEqual({ ...zero, R: fixture.remaining });
            spent = true;
          }
          if (session.play?.turnStep === 'end') {
            expect(spent).toBe(true);
            expect(pool).toEqual({ ...zero, R: fixture.remaining });
            retainedAtEnd = true;
          }
          let move: string | undefined;
          if (decision.kind === 'combat-attackers') {
            move = decision.options.find((option) => option.id.startsWith('combat-attack-add-'))?.id;
            if (move === undefined) {
              expect(session.play?.attackers?.staged).toHaveLength(fixture.colors.length);
              declared = true;
              move = session.play?.attackers?.confirm;
            }
          } else if (decision.kind === 'color-choice') {
            expect(declared).toBe(true);
            expect(decision.seat).toBe(fixture.seat);
            expect(decision.options.map((option) => option.id).sort()).toEqual([
              'color-choice-G',
              'color-choice-R',
            ]);
            const color = fixture.colors[chosen];
            expect(color, 'One choice per attacker, with no extra mana').toBeDefined();
            move = `color-choice-${color!}`;
            chosen += 1;
          } else if (decision.kind === 'mana-payment') {
            expect(cast).toBe(true);
            expect(decision.seat).toBe(fixture.seat);
            move = decision.options.find((option) => option.id.startsWith('mana-pool-'))?.id;
          } else if (decision.kind === 'priority' && crossedCombat && !cast) {
            const oid = session.view.seats[fixture.seat].hand?.find(
              (card) => card.name === fixture.spell,
            )?.oid;
            move = session.play?.objectActions.find(
              (action) => action.category === 'cast' && action.oid === oid,
            )?.move;
            expect(
              move,
              'The trigger mana casts a non-Elemental creature without other mana sources',
            ).toBeDefined();
            cast = true;
          }
          move ??= decision.options.find((option) =>
            ['pregame-start-seat-0', 'pregame-keep', 'pass', 'combat-blockers-commit'].includes(option.id),
          )?.id;
          if (move === undefined) throw new Error(`Unhandled ${decision.kind}`);
          const next = await session.submit(move);
          if (!next.ok) throw new Error(next.error.message);
          session = next.session;
        }
        expect({ declared, chosen, produced, crossedCombat, spent, retainedAtEnd, expired }).toEqual({
          declared: true,
          chosen: fixture.colors.length,
          produced: true,
          crossedCombat: true,
          spent: true,
          retainedAtEnd: true,
          expired: true,
        });
      } catch (cause) {
        throw new Error(`${String(cause)}\n${trace.join('\n')}`, { cause });
      } finally {
        try {
          await session?.close();
        } finally {
          await backend.shutdown?.();
        }
      }
    },
    120_000,
  );
}

forgeIt(
  "lets Forge's engine attack with Radha's team, then spend and retain the trigger mana for seat 1 (#390)",
  async () => {
    const names = ['Grand Warlord Radha', 'Raging Goblin', 'Wall of Blossoms', 'Juggernaut', 'Mountain'];
    const engineSeat = 1;
    const attacker = {
      ...empty,
      hand: ['Juggernaut'],
      battlefield: ['Grand Warlord Radha', ...Array<string>(4).fill('Raging Goblin'), 'Wall of Blossoms'],
    };
    const backend = await snapshotForgeScenarioBackend(
      { schemaVersion: 1, active: engineSeat, phase: 'MAIN1', seats: [empty, attacker] },
      { diagnosticCardNames: names },
    );
    if (backend === null) throw new Error('Required installed Forge is absent');
    const deck = { name: 'radha-engine-trigger', cards: names.map((name) => ({ name, count: 20 })) };
    let session: ObservedSession | undefined;
    const trace: string[] = [];
    const total = (pool: PlayManaPool) => pool.W + pool.U + pool.B + pool.R + pool.G + pool.C;
    try {
      const opened = await backend.open({
        content: { kind: 'printed', format: 'legacy-cube-2021-08' },
        seats: [
          { name: 'Seat 0', controller: 'local', deck },
          { name: 'Seat 1', controller: 'engine', deck },
        ],
        seed: 'radha-engine-trigger-1',
        maximumTurns: 5,
      });
      if (!opened.ok) throw new Error(opened.error.message);
      session = opened.session;
      const turn = session.view.turn.number;
      let attackers = 0;
      let peak = 0;
      let castAfterCombat = false;
      let retainedAtEnd = false;
      let expired = false;
      for (let steps = 0; steps < 160 && session.status === 'awaiting'; steps += 1) {
        const decision = session.decision;
        if (decision === null) throw new Error('Missing Radha decision');
        trace.push(
          `${session.view.turn.number}/${session.play?.turnStep} ${decision.seat}/${decision.kind}: ${decision.options.map((option) => option.id).join(',')}`,
        );
        expect(decision.seat, 'Forge answers every engine-seat decision itself').toBe(0);
        const pool = session.play?.manaPools?.[engineSeat];
        if (pool === undefined) throw new Error('Missing engine mana pool');
        expect(session.play?.manaPools?.[0]).toEqual(zero);
        expect({ W: pool.W, U: pool.U, B: pool.B, C: pool.C }).toEqual({ W: 0, U: 0, B: 0, C: 0 });
        if (session.view.turn.number > turn) {
          expect(pool).toEqual(zero);
          expired = true;
          break;
        }
        const battlefield = session.view.seats[engineSeat].battlefield;
        attackers = Math.max(attackers, battlefield.filter((card) => card.attacking).length);
        peak = Math.max(peak, total(pool));
        const step = session.play?.turnStep;
        if (
          (step === 'postcombatMain' || step === 'end') &&
          battlefield.some((card) => card.name === 'Juggernaut')
        ) {
          expect(battlefield.filter((card) => card.name === 'Mountain')).toEqual([]);
          castAfterCombat = true;
        }
        if (step === 'end') {
          expect(castAfterCombat).toBe(true);
          expect(total(pool)).toBe(attackers - 4);
          retainedAtEnd = true;
        }
        const move = decision.options.find((option) =>
          ['pregame-start-seat-0', 'pregame-keep', 'pass', 'combat-blockers-commit'].includes(option.id),
        )?.id;
        if (move === undefined) throw new Error(`Unhandled ${decision.kind}`);
        const next = await session.submit(move);
        if (!next.ok) throw new Error(next.error.message);
        session = next.session;
      }
      expect({ attackers, peak, castAfterCombat, retainedAtEnd, expired }).toEqual({
        attackers: 5,
        peak: 5,
        castAfterCombat: true,
        retainedAtEnd: true,
        expired: true,
      });
    } catch (cause) {
      throw new Error(`${String(cause)}\n${trace.join('\n')}`, { cause });
    } finally {
      try {
        await session?.close();
      } finally {
        await backend.shutdown?.();
      }
    }
  },
  120_000,
);
