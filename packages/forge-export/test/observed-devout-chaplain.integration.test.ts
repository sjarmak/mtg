/** Devout Chaplain pays {T} and taps two other selected Humans to exile a target artifact (AVR Humans). */
import { expect, it } from 'vitest';
import type { ObservedSession, SessionSpec } from '@mtg/engine';
import { installedForgeDiagnosticScenarioBackend } from '../src/observed/installed';

const forgeIt = process.env['MTG_REQUIRE_FORGE_BRIDGE'] === '1' ? it : it.skip;

forgeIt(
  "Devout Chaplain taps itself and two selected Humans to exile the opponent's Vanguard's Shield",
  async () => {
    const table: SessionSpec = {
      content: { kind: 'printed', format: 'avr' },
      seats: [
        {
          name: 'Humans',
          controller: 'local',
          deck: { name: 'setup', cards: [{ name: 'Plains', count: 60 }] },
        },
        {
          name: 'Opponent',
          controller: 'engine',
          deck: { name: 'setup', cards: [{ name: 'Plains', count: 60 }] },
        },
      ],
      seed: 'devout-chaplain-tap-humans',
      maximumTurns: 4,
    };
    const backend = installedForgeDiagnosticScenarioBackend(
      {
        schemaVersion: 1,
        active: 0,
        phase: 'MAIN1',
        seats: [
          {
            life: 20,
            hand: [],
            battlefield: ['Devout Chaplain', 'Devout Chaplain', 'Devout Chaplain', 'Plains'],
            library: ['Plains', 'Plains', 'Plains'],
            graveyard: [],
          },
          {
            life: 20,
            hand: [],
            battlefield: ["Vanguard's Shield"],
            library: ['Plains', 'Plains'],
            graveyard: [],
          },
        ],
      },
      new Set(['Devout Chaplain', "Vanguard's Shield", 'Plains']),
    );
    if (backend === null) throw new Error('Installed Forge required');
    let session: ObservedSession | undefined;
    let activated = false;
    let selected: readonly string[] = [];
    let resolved = false;
    let trace: readonly string[] = [];
    try {
      const opened = await backend.open(table);
      if (!opened.ok) throw new Error(opened.error.message);
      session = opened.session;
      for (let steps = 0; steps < 60 && session.status === 'awaiting'; steps += 1) {
        const [pilot, opponent] = session.view.seats;
        const chaplains = pilot.battlefield.filter((card) => card.name === 'Devout Chaplain');
        if (activated && opponent.exile.some((card) => card.name === "Vanguard's Shield")) {
          // The source pays {T}; the two selected Humans are the other two Chaplains.
          expect(opponent.battlefield.some((card) => card.name === "Vanguard's Shield")).toBe(false);
          expect(chaplains).toHaveLength(3);
          expect(chaplains.every((card) => card.tapped)).toBe(true);
          expect(new Set(selected).size).toBe(2);
          expect(selected.every((oid) => chaplains.some((card) => card.oid === oid))).toBe(true);
          resolved = true;
          break;
        }
        const decision = session.decision!;
        trace = [
          ...trace,
          `${decision.kind}: ${decision.prompt} || ${decision.options.map((option) => option.text).join(' | ')}`,
        ];
        let move: string | undefined;
        if (decision.kind === 'priority') {
          const activate = decision.options.find(
            (option) => option.text.startsWith('Devout Chaplain:') && option.text.includes('Exile target'),
          );
          if (!activated && activate !== undefined) {
            activated = true;
            move = activate.id;
          } else {
            move = decision.options.find((option) => option.text === 'Pass priority')?.id;
          }
        } else if (decision.kind === 'cost-tap-selection') {
          const choice = decision.options.find(
            (option) =>
              option.targets[0]?.name === 'Devout Chaplain' && !selected.includes(option.targets[0].oid),
          );
          if (choice?.targets[0] !== undefined) selected = [...selected, choice.targets[0].oid];
          move = choice?.id;
        } else {
          move = decision.options.find((option) => option.targets[0]?.name === "Vanguard's Shield")?.id;
        }
        if (move === undefined)
          throw new Error(`No move for ${JSON.stringify(decision)}\n${trace.join('\n')}`);
        const advanced = await session.submit(move);
        if (!advanced.ok) throw new Error(`${advanced.error.message}\n${trace.join('\n')}`);
        session = advanced.session;
      }
      const evidence = trace.join('\n');
      expect(activated, evidence).toBe(true);
      expect(selected, evidence).toHaveLength(2);
      expect(resolved, evidence).toBe(true);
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
