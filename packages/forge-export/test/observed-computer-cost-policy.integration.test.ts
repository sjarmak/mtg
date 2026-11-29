/** Conditional cost payment is a computer answer, never strict bridge coverage. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { COMMANDER_RULES, type ObservedSession, type SeatController, type TableView } from '@mtg/engine';
import { compileInstalledForgeBridge } from '../src/observed/installed';
import { snapshotForgeScenarioBackend } from './support/snapshot-backend';

const required = process.env['MTG_REQUIRE_FORGE_BRIDGE'] === '1';
let compiled: ReturnType<typeof compileInstalledForgeBridge>;
beforeAll(() => {
  if (required && process.env['MTG_FORGE_TEST_SNAPSHOT'] === undefined)
    compiled = compileInstalledForgeBridge();
});
afterAll(() => compiled?.dispose());

interface Witness {
  readonly name: string;
  readonly battlefield: readonly string[];
  readonly hand?: readonly string[];
  readonly engineActivates?: boolean;
  readonly fallbackMethod?: string;
  readonly paid: (view: TableView) => boolean;
}
const witnesses: readonly Witness[] = [
  {
    name: 'Breya, Etherium Shaper',
    battlefield: ['Breya, Etherium Shaper', 'Ornithopter', 'Memnite', 'Wastes', 'Wastes'],
    paid: (view) =>
      view.seats[0].graveyard.filter((card) =>
        ['Breya, Etherium Shaper', 'Ornithopter', 'Memnite'].includes(card.name),
      ).length === 2 &&
      view.seats[0].battlefield.filter((card) => card.name === 'Wastes' && card.tapped).length === 2,
  },
  {
    name: 'Lathril, Blade of the Elves',
    battlefield: ['Lathril, Blade of the Elves', ...Array<string>(10).fill('Llanowar Elves')],
    paid: (view) =>
      view.seats[0].battlefield.filter((card) => card.tapped).length === 11 &&
      view.seats[0].life === 15 &&
      view.seats[1].life === 30,
  },
  {
    name: 'Lotleth Troll',
    battlefield: ['Lotleth Troll'],
    hand: ['Llanowar Elves'],
    paid: (view) => view.seats[0].graveyard.some((card) => card.name === 'Llanowar Elves'),
  },
  {
    name: 'Hordewing Skaab',
    battlefield: ['Hordewing Skaab', 'Walking Corpse'],
    engineActivates: true,
    fallbackMethod: 'chooseCardsToDiscardFrom',
    paid: (view) => view.seats[0].graveyard.some((card) => card.name === 'Forest'),
  },
];

async function witnessCost(witness: Witness, controller: SeatController): Promise<void> {
  const backend = await snapshotForgeScenarioBackend(
    {
      schemaVersion: 1,
      active: 0,
      phase: 'MAIN1',
      seats: [
        {
          life: 5,
          hand: witness.hand ?? [],
          battlefield: witness.battlefield,
          library: ['Forest', 'Forest', 'Forest', 'Forest'],
          graveyard: [],
        },
        {
          life: 40,
          hand: [],
          battlefield: [],
          library: ['Swamp', 'Swamp'],
          graveyard: [],
        },
      ],
    },
    {
      ...(compiled ? { compiledBridgeClasses: compiled.classDirectory } : {}),
      diagnosticCardNames: [
        ...new Set([
          ...witness.battlefield,
          ...(witness.hand ?? []),
          'Forest',
          'Swamp',
          'Trostani Discordant',
        ]),
      ],
      unreviewedChoices: 'computer',
    },
  );
  if (backend === null) throw new Error('Installed Forge required');
  let session: ObservedSession | undefined;
  const trace: string[] = [];
  try {
    const opened = await backend.open({
      content: { kind: 'printed', format: 'commander-precons' },
      rules: COMMANDER_RULES,
      seats: [
        {
          name: 'Cost payer',
          controller,
          deck: {
            name: 'cost payer',
            commanders: [{ name: 'Trostani Discordant', count: 1 }],
            cards: [{ name: 'Forest', count: 60 }],
          },
        },
        {
          name: 'Observer',
          controller: 'local',
          deck: {
            name: 'observer',
            commanders: [{ name: 'Trostani Discordant', count: 1 }],
            cards: [{ name: 'Swamp', count: 60 }],
          },
        },
      ],
      seed: `computer-cost-${witness.name}-${controller}`,
      maximumTurns: 2,
    });
    if (!opened.ok) throw new Error(opened.error.message);
    session = opened.session;
    let activated = false;
    for (let index = 0; index < 60 && !witness.paid(session.view); index += 1) {
      const decision = session.decision;
      if (decision === null) break;
      trace.push(
        `${decision.kind}: ${decision.prompt} || ${decision.options.map((option) => `${option.id}=${option.text}`).join(' | ')}`,
      );
      const ability =
        !activated && decision.seat === 0
          ? decision.options.find(
              (option) => option.text.includes(witness.name) && !option.id.startsWith('mana-'),
            )
          : undefined;
      if (ability !== undefined) activated = true;
      const move =
        ability ??
        (decision.kind === 'mana-payment'
          ? decision.options.find((option) => option.id.startsWith('mana-source-'))
          : undefined) ??
        (witness.name === 'Hordewing Skaab' && decision.kind === 'combat-attackers'
          ? decision.options.find((option) => option.id.startsWith('combat-attack-add-'))
          : undefined) ??
        decision.options.find(
          (option) => option.id === 'combat-attackers-commit' || option.id === 'combat-blockers-commit',
        ) ??
        decision.options.find((option) => option.text === 'Pass priority') ??
        decision.options.find((option) => /gain 5 life/iu.test(option.text)) ??
        decision.options.find((option) => option.text.includes(witness.name)) ??
        decision.options.find((option) => option.text.includes('Island')) ??
        decision.options[0];
      if (move === undefined) throw new Error('Cost witness has no legal move');
      const advanced = await session.submit(move.id);
      if (!advanced.ok) throw new Error(`${advanced.error.message}\n${trace.join('\n')}`);
      session = advanced.session;
    }
    expect(witness.paid(session.view), trace.join('\n')).toBe(true);
    if (controller === 'local')
      expect(
        session.events.some((event) => {
          const detail = event.detail as {
            kind?: string;
            method?: string;
            source?: string;
            answer?: string;
          } | null;
          return (
            detail?.kind === 'unreviewed-choice' &&
            detail.source === witness.name &&
            detail.method === (witness.fallbackMethod ?? 'getCostDecisionMaker')
          );
        }),
        JSON.stringify(session.events.filter((event) => event.detail !== null)),
      ).toBe(true);
  } finally {
    try {
      await session?.close();
    } finally {
      await backend.shutdown?.();
    }
  }
}

describe.skipIf(!required)('computer cost policy', () => {
  for (const witness of witnesses)
    // Forge's AI declines the other optional abilities in these positions.
    // Those cases prove the local policy, not an engine activation it never made.
    it.each(witness.engineActivates ? (['local', 'engine'] as const) : (['local'] as const))(
      `${witness.name} pays its refused cost for %s`,
      async (controller) => {
        await witnessCost(witness, controller);
      },
      120_000,
    );
});
