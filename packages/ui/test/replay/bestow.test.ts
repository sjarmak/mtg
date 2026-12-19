/** Bestow survives the live choice, event-log boundary, and replay stack. */
import { expect, it } from 'vitest';
import { basicLand, parseCard } from '@mtg/dsl';
import { pendingDecision, reduce, scenario, tableEntries, tableObjects } from '@mtg/kernel';
import { buildPrompt } from '../../src/routes/play/prompt';
import { boardFrame } from '../../src/routes/replay/frame';
import { GameRecordSchema } from '../../src/routes/replay/log-schema';
import { describeAction, namesFor } from '../../src/routes/replay/narrate';
import { readEventLog } from '../../src/routes/replay/read-log';
import { decisionRecord, snapshotOf, stepRecord, writeEventLog } from '../../tools/record-replay';

it('labels and records the targeted alternate price separately from the creature price', () => {
  const card = parseCard({
    kind: 'creature',
    id: 'test-bestow-replay',
    name: 'Canopy Guest',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { G: 1 },
    colors: ['G'],
    enchantment: true,
    power: 1,
    toughness: 2,
    bestow: {
      manaCost: { generic: 2, G: 1 },
      modifications: [{ kind: 'statBonus', power: 1, toughness: 2 }],
    },
  });
  const host = parseCard({
    kind: 'creature',
    id: 'test-bestow-host',
    name: 'Patient Guest',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 2 },
    manaCost: {},
    power: 2,
    toughness: 3,
  });
  const state = scenario({
    seed: 'ui/replay/bestow',
    battlefield: [
      { card: host, controller: 0 },
      ...Array.from({ length: 3 }, () => ({ card: basicLand('Forest', 'TST', 3), controller: 0 as const })),
    ],
    hands: [[card], []],
  }).state;
  const decision = pendingDecision(state);
  if (decision === null) throw new Error('missing priority');
  const index = decision.options.findIndex((a) => a.type === 'castSpell' && a.castingCost === 'bestow');
  const action = decision.options[index];
  if (action?.type !== 'castSpell') throw new Error('missing Bestow');
  const choices = buildPrompt(state, decision, ['You', 'Bot']).choices;
  expect(choices.find((choice) => choice.index === index)).toMatchObject({
    label: 'Cast Canopy Guest — Bestow → your Patient Guest',
    detail: 'Pay {2}{G} (Bestow)',
  });
  expect(choices.some((choice) => choice.label === 'Cast Canopy Guest')).toBe(true);
  const cast = reduce(state, action);
  const game = GameRecordSchema.parse({
    record: 'game',
    game: 0,
    seed: 'ui/replay/bestow',
    startingPlayer: 0,
    maximumTurns: 1,
    seats: [
      { bot: 'scripted', deck: 'Guest' },
      { bot: 'none', deck: 'Other' },
    ],
    cards: Object.fromEntries(
      tableObjects(cast.state.objects).map((object) => [object.card.id, object.card]),
    ),
    objects: Object.fromEntries(
      tableEntries(cast.state.objects).map(([oid, object]) => [
        oid,
        { card: object.card.id, owner: object.owner, token: object.token },
      ]),
    ),
    steps: 1,
    result: { winner: null, loser: null, reason: 'turnLimit', endedOnTurn: 1 },
  });
  const step = stepRecord(
    0,
    0,
    state,
    cast.events,
    snapshotOf(cast.state),
    decisionRecord(state, decision, action, 24),
    action,
  );
  const text = writeEventLog('packages/ui/test/replay/bestow.test.ts', [{ game, steps: [step] }]);
  const recorded = readEventLog(text).games[0]!;
  const frame = recorded.steps[0]!;
  expect(frame.action).toMatchObject({ type: 'castSpell', castingCost: 'bestow', targets: action.targets });
  expect(frame.state.stack).toContainEqual(expect.objectContaining({ castingCost: 'bestow' }));
  expect(describeAction(frame.action!, namesFor(recorded, frame.seq))).toContain('using its bestow cost');
  expect(
    boardFrame(recorded, frame.state, frame.active, null, namesFor(recorded, frame.seq)).stack.entries,
  ).toContainEqual(expect.objectContaining({ modeLabel: 'Bestow' }));
});
