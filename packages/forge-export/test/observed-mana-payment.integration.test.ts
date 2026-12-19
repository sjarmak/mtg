/** Installed-Forge regressions for the Cube campaign mana-payment failures, and for multi-mana sources (#351). */
import { expect, it } from 'vitest';
import type { ObservedSession, SessionSpec } from '@mtg/engine';
import { snapshotForgeScenarioBackend } from './support/snapshot-backend';

const forgeIt = process.env['MTG_REQUIRE_FORGE_BRIDGE'] === '1' ? it : it.skip;
const emptySeat = {
  life: 20,
  hand: [],
  library: Array<string>(20).fill('Plains'),
  battlefield: [],
  graveyard: [],
};

function table(seed: string): SessionSpec {
  const deck = {
    name: 'mana-payment-regression',
    cards: [
      { name: 'Wall of Blossoms', count: 20 },
      { name: 'Tropical Island', count: 10 },
      { name: 'Lavaclaw Reaches', count: 10 },
      { name: 'Taiga', count: 10 },
      { name: 'Island', count: 10 },
    ],
  };
  return {
    content: { kind: 'printed', format: 'legacy-cube-2021-08' },
    seats: [
      { name: 'Local', controller: 'local', deck },
      { name: 'Opponent', controller: 'local', deck },
    ],
    seed,
    maximumTurns: 2,
  };
}

function optionSource(session: ObservedSession, move: string): string | undefined {
  return session.decision?.options.find((option) => option.id === move)?.targets[0]?.name;
}

function manaOutput(session: ObservedSession, move: string): string | undefined {
  return session.play?.objectActions.find((action) => action.move === move)?.manaOutput;
}

async function reachCast(
  start: ObservedSession,
  card = 'Wall of Blossoms',
): Promise<{
  readonly session: ObservedSession;
  readonly move: string;
}> {
  let session = start;
  const trace: string[] = [];
  for (let submitted = 0; submitted < 12; submitted += 1) {
    const handOid = session.view.seats[0].hand?.find((held) => held.name === card)?.oid;
    const cast = session.play?.objectActions.find(
      (action) => action.category === 'cast' && action.oid === handOid,
    );
    if (cast !== undefined) return { session, move: cast.move };
    const move =
      session.decision?.options.find(
        (option) => option.text === 'Play first' || option.text === 'Keep this hand',
      )?.id ?? session.play?.passPriority;
    trace.push(
      `${session.decision?.kind ?? 'none'}: ${session.decision?.options.map((option) => option.text).join(' | ') ?? 'none'}`,
    );
    if (move === null || move === undefined)
      throw new Error(`Forge offered no route to ${card}: ${trace.join(' -> ')}`);
    const advanced = await session.submit(move);
    if (!advanced.ok) throw new Error(advanced.error.message);
    session = advanced.session;
  }
  throw new Error(`Forge did not reach ${card}: ${trace.join(' -> ')}`);
}

forgeIt(
  'keeps both independently chosen combo mana during payment (#388)',
  async () => {
    const names = ['Smokebraider', 'Voice of Resurgence', 'Mountain'];
    const deck = { name: 'combo-mana', cards: names.map((name) => ({ name, count: 20 })) };
    const backend = await snapshotForgeScenarioBackend(
      {
        schemaVersion: 1,
        active: 0,
        phase: 'MAIN1',
        seats: [
          {
            ...emptySeat,
            hand: ['Voice of Resurgence'],
            battlefield: ['Smokebraider'],
            library: Array<string>(10).fill('Mountain'),
          },
          { ...emptySeat, library: Array<string>(10).fill('Mountain') },
        ],
      },
      { diagnosticCardNames: names },
    );
    if (backend === null) throw new Error('Required installed Forge is absent');
    let session: ObservedSession | undefined;
    try {
      const opened = await backend.open({
        content: { kind: 'printed', format: 'legacy-cube-2021-08' },
        seats: [
          { name: 'Local', controller: 'local', deck },
          { name: 'Opponent', controller: 'local', deck },
        ],
        seed: 'combo-mana-split',
        maximumTurns: 2,
      });
      if (!opened.ok) throw new Error(opened.error.message);
      const reached = await reachCast(opened.session, 'Voice of Resurgence');
      session = reached.session;
      const submit = async (move: string) => {
        const result = await session!.submit(move);
        if (!result.ok) throw new Error(result.error.message);
        session = result.session;
      };
      await submit(reached.move);
      const activation = session.decision?.options.find((option) =>
        option.targets.some((target) => target.name === names[0]),
      );
      if (activation === undefined) throw new Error('Missing combo mana activation');
      await submit(activation.id);
      for (const color of ['W', 'G']) {
        const move = session.decision?.options.find((option) => option.id === `color-choice-${color}`);
        expect(move, session.decision?.options.map((option) => option.text).join(' | ')).toBeDefined();
        await submit(move!.id);
      }
      for (let count = 0; session!.decision?.kind === 'mana-payment' && count < 2; count += 1) {
        const floating = session!.decision.options.find((option) => option.id.startsWith('mana-pool-'));
        if (floating === undefined) throw new Error('Combo mana left the spell unpaid');
        await submit(floating.id);
      }
      expect(session!.decision?.kind).not.toBe('mana-payment');
      expect(session!.view.stack).toContainEqual(expect.objectContaining({ name: 'Voice of Resurgence' }));
      expect(session!.view.seats[0].battlefield).toContainEqual(
        expect.objectContaining({ name: 'Smokebraider', tapped: true }),
      );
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

for (const fixture of [
  {
    label: 'Tropical Island plus Lavaclaw Reaches',
    flexible: 'Tropical Island',
    generic: 'Lavaclaw Reaches',
  },
  { label: 'Taiga plus Island', flexible: 'Taiga', generic: 'Island' },
] as const) {
  forgeIt(
    `preserves green while casting Wall of Blossoms with ${fixture.label}`,
    async () => {
      const backend = await snapshotForgeScenarioBackend(
        {
          schemaVersion: 1,
          active: 0,
          phase: 'MAIN1',
          seats: [
            {
              ...emptySeat,
              hand: ['Wall of Blossoms'],
              battlefield: [fixture.flexible, fixture.generic],
            },
            emptySeat,
          ],
        },
        { timeoutMs: 180_000 },
      );
      if (backend === null) throw new Error('Required installed Forge is absent');
      let session: ObservedSession | undefined;
      try {
        const opened = await backend.open(table(`mana-payment-${fixture.generic}`));
        if (!opened.ok) throw new Error(opened.error.message);
        const reached = await reachCast(opened.session);
        session = reached.session;

        const started = await session.submit(reached.move);
        if (!started.ok) throw new Error(started.error.message);
        session = started.session;
        expect(session.decision?.kind).toBe('mana-payment');
        const genericMove = session.play?.automatic?.move;
        if (genericMove === undefined) throw new Error('Missing first automatic mana payment');
        expect(optionSource(session, genericMove)).toBe(fixture.generic);

        const paidGeneric = await session.submit(genericMove);
        if (!paidGeneric.ok) throw new Error(paidGeneric.error.message);
        session = paidGeneric.session;
        const greenMove = session.play?.automatic?.move;
        if (greenMove === undefined) throw new Error('Missing green automatic mana payment');
        expect(optionSource(session, greenMove)).toBe(fixture.flexible);
        expect(manaOutput(session, greenMove)).toBe('G');

        const paidGreen = await session.submit(greenMove);
        if (!paidGreen.ok) throw new Error(paidGreen.error.message);
        session = paidGreen.session;
        expect(session.decision?.kind).not.toBe('mana-payment');
        expect(session.view.stack).toContainEqual(expect.objectContaining({ name: 'Wall of Blossoms' }));
      } finally {
        try {
          await session?.close();
        } finally {
          await backend.shutdown?.();
        }
      }
    },
    180_000,
  );
}

/**
 * #351: Rofellos adds {G} per Forest and Ancient Tomb adds {C}{C}. The bridge
 * offered each as one mana, so the planner counted four against Thragtusk's
 * {4}{G} (and two against the Sword's {3}) and declared cancel. Each forced
 * payment is now paid by automatic moves alone.
 */
for (const fixture of [
  {
    label: 'Thragtusk from Rofellos, two Forests and an Island',
    spell: 'Thragtusk',
    battlefield: ['Rofellos, Llanowar Emissary', 'Forest', 'Forest', 'Island'],
    source: 'Rofellos, Llanowar Emissary',
    text: 'Activate Rofellos, Llanowar Emissary for {G}{G}',
  },
  {
    label: 'Sword of Fire and Ice from Ancient Tomb and an Island',
    spell: 'Sword of Fire and Ice',
    battlefield: ['Ancient Tomb', 'Island'],
    source: 'Ancient Tomb',
    text: 'Activate Ancient Tomb for {C}{C}',
  },
] as const) {
  forgeIt(
    `pays ${fixture.label} without a click`,
    async () => {
      const backend = await snapshotForgeScenarioBackend(
        {
          schemaVersion: 1,
          active: 0,
          phase: 'MAIN1',
          seats: [{ ...emptySeat, hand: [fixture.spell], battlefield: [...fixture.battlefield] }, emptySeat],
        },
        { timeoutMs: 180_000 },
      );
      if (backend === null) throw new Error('Required installed Forge is absent');
      let session: ObservedSession | undefined;
      try {
        const opened = await backend.open(table(`mana-payment-351-${fixture.source}`));
        if (!opened.ok) throw new Error(opened.error.message);
        const reached = await reachCast(opened.session, fixture.spell);
        session = reached.session;
        const started = await session.submit(reached.move);
        if (!started.ok) throw new Error(started.error.message);
        session = started.session;
        expect(session.decision?.kind).toBe('mana-payment');
        expect(session.play?.automatic?.reason).toBe('mana-payment');
        expect(
          session.decision?.options
            .filter((option) => optionSource(session as ObservedSession, option.id) === fixture.source)
            .map((option) => option.text),
        ).toEqual([fixture.text]);

        const reasons: string[] = [];
        for (
          let paid = 0;
          paid < fixture.battlefield.length && session.decision?.kind === 'mana-payment';
          paid++
        ) {
          const automatic = session.play?.automatic;
          if (automatic === undefined || automatic === null) {
            throw new Error(`No automatic payment after ${reasons.join(', ')}`);
          }
          reasons.push(automatic.reason);
          const advanced = await session.submit(automatic.move);
          if (!advanced.ok) throw new Error(advanced.error.message);
          session = advanced.session;
        }
        expect(reasons.length).toBeGreaterThan(0);
        expect(reasons.every((reason) => reason === 'mana-payment')).toBe(true);
        expect(session.decision?.kind).not.toBe('mana-payment');
        expect(session.view.stack).toContainEqual(expect.objectContaining({ name: fixture.spell }));
      } finally {
        try {
          await session?.close();
        } finally {
          await backend.shutdown?.();
        }
      }
    },
    180_000,
  );
}

function gtcTable(seed: string): SessionSpec {
  const deck = { name: 'mana-trigger-regression', cards: [{ name: 'Plains', count: 60 }] };
  return {
    content: { kind: 'printed', format: 'gtc' },
    seats: [
      { name: 'Local', controller: 'local', deck },
      { name: 'Opponent', controller: 'local', deck },
    ],
    seed,
    maximumTurns: 2,
  };
}

for (const fixture of [
  {
    label: 'Crypt Ghast in the library',
    spell: 'Syndic of Tithes',
    battlefield: ['Swamp', 'Orzhov Guildgate', 'Plains'],
    library: ['Crypt Ghast', 'Plains', 'Plains'],
  },
  {
    label: 'Crypt Ghast on the battlefield',
    spell: 'Syndic of Tithes',
    battlefield: ['Crypt Ghast', 'Swamp', 'Orzhov Guildgate', 'Plains', 'Plains'],
    library: ['Plains', 'Plains', 'Plains'],
  },
  {
    label: 'Forsaken Monument doubling every colorless tap',
    spell: 'Duplicant',
    battlefield: ['Forsaken Monument', 'Wastes', 'Wastes', 'Wastes'],
    library: ['Plains', 'Plains', 'Plains'],
  },
] as const) {
  forgeIt(
    `pays ${fixture.spell} without a click with ${fixture.label}`,
    async () => {
      const backend = await snapshotForgeScenarioBackend(
        {
          schemaVersion: 1,
          active: 0,
          phase: 'MAIN1',
          seats: [
            {
              ...emptySeat,
              hand: [fixture.spell],
              battlefield: [...fixture.battlefield],
              library: [...fixture.library],
            },
            emptySeat,
          ],
        },
        { timeoutMs: 180_000 },
      );
      if (backend === null) throw new Error('Required installed Forge is absent');
      let session: ObservedSession | undefined;
      try {
        const opened = await backend.open(gtcTable(`mana-trigger-${fixture.label}`));
        if (!opened.ok) throw new Error(opened.error.message);
        const reached = await reachCast(opened.session, fixture.spell);
        session = reached.session;
        const started = await session.submit(reached.move);
        if (!started.ok) throw new Error(started.error.message);
        session = started.session;
        expect(session.decision?.kind).toBe('mana-payment');

        const paidWith: string[] = [];
        for (let paid = 0; paid < 8 && session.decision?.kind === 'mana-payment'; paid++) {
          const automatic = session.play?.automatic;
          if (automatic === undefined || automatic === null) {
            throw new Error(`No automatic payment after ${paidWith.join(', ')}`);
          }
          expect(automatic.reason).toBe('mana-payment');
          paidWith.push(optionSource(session, automatic.move) ?? automatic.move);
          const advanced = await session.submit(automatic.move);
          if (!advanced.ok) throw new Error(advanced.error.message);
          session = advanced.session;
        }
        expect(session.decision?.kind).not.toBe('mana-payment');
        expect(session.view.stack).toContainEqual(expect.objectContaining({ name: fixture.spell }));
      } finally {
        try {
          await session?.close();
        } finally {
          await backend.shutdown?.();
        }
      }
    },
    180_000,
  );
}
