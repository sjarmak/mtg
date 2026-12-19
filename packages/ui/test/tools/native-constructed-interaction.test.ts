import { exampleCard, parseCard } from '@mtg/dsl';
import { choose, createSession, humanSeat, lookupObject, pendingDecision, scenario } from '@mtg/kernel';
import { expect, it } from 'vitest';
import { nativeConstructedView } from '../../src/lab/native-constructed-interaction';
import {
  openNativeConstructedReplay,
  recordNativeConstructedReplay,
} from '../../src/lab/native-constructed-replay';
import {
  validateNativeConstructedDeck,
  type NativeConstructedInventory,
} from '../../src/lab/native-constructed';
import { dealNativeConstructedGame } from '../../src/routes/play/deal';

it('deals and reopens a saved deck by exact card ID, rejecting missing cards and split excess copies', async () => {
  const land = exampleCard('slc-mountain');
  const creature = exampleCard('slc-emberflow-raider');
  const formatId = land.set.code.toLowerCase();
  const cards = new Map([land, creature].map((card) => [card.id, card]));
  const inventory: NativeConstructedInventory = {
    schemaVersion: 1,
    formats: [{ id: formatId, name: 'Fixture', origin: 'printed', startingLife: 20, decks: [] }],
  };
  const deck = {
    schemaVersion: 1 as const,
    formatId,
    name: 'Custom',
    slots: [
      { cardId: land.id, count: 56 },
      { cardId: creature.id, count: 4 },
    ],
  };
  const deckIds = [deck, deck] as const;
  const seed = 'native-constructed/custom';
  const dealt = dealNativeConstructedGame(inventory, cards, formatId, deckIds, seed);
  expect(dealt.botPolicy).toBe('strong');
  expect(dealt.botThinks).toBe(true);
  const { setup, seats } = dealt;
  expect(setup.decks[0].cards.slice(-4)).toEqual(Array(4).fill(creature));
  const started = createSession(setup, seats);
  const kept = started.pending?.options.findIndex(({ type }) => type === 'keepHand') ?? -1;
  expect(kept).toBeGreaterThanOrEqual(0);
  const played = choose(started, kept);
  const record = await recordNativeConstructedReplay(inventory, cards, {
    formatId,
    deckIds,
    seed,
    moves: played.choices,
  });
  await expect(
    openNativeConstructedReplay(inventory, cards, JSON.parse(JSON.stringify(record)), 0),
  ).resolves.toEqual(nativeConstructedView(played, 0));
  expect(validateNativeConstructedDeck(new Map([[land.id, land]]), formatId, deck)).toMatchObject({
    ok: false,
    findings: [{ code: 'unsupported-card', detail: creature.id }],
  });
  expect(
    validateNativeConstructedDeck(cards, formatId, {
      ...deck,
      slots: [...deck.slots, { cardId: creature.id, count: 1 }],
    }),
  ).toMatchObject({ ok: false, findings: [{ code: 'copy-limit', detail: creature.name }] });
});

it('projects a legal land play and separates a mixed-target cast from its source and payment', () => {
  const creature = exampleCard('slc-emberflow-raider');
  const spell = parseCard({
    ...exampleCard('slc-lightning-lash'),
    manaCost: { generic: 0 },
    colors: [],
    effects: [
      { kind: 'dealDamage', amount: 1, target: { kind: 'targetCreature' } },
      { kind: 'dealDamage', amount: 2, target: { kind: 'targetPlayer' } },
    ],
    additionalCost: { discard: 1 },
  });
  const land = exampleCard('slc-mountain');
  const { state, events } = scenario({
    hands: [[spell, land, creature], [creature]],
    battlefield: [{ card: creature, controller: 1 }],
  });
  const pending = pendingDecision(state);
  if (pending === null) throw new Error('Expected priority');
  const cast = pending.options.findIndex(
    (action) =>
      action.type === 'castSpell' &&
      action.discards?.includes(state.players[0].hand[2]!) &&
      action.targets.some((target) => target?.kind === 'player' && target.player === 1),
  );
  expect(cast).toBeGreaterThanOrEqual(0);
  const session = {
    state,
    events,
    pending,
    seats: [humanSeat('Player'), humanSeat('Opponent')] as const,
    result: null,
    beat: null,
    choices: [],
    decisions: 0,
    committed: null,
  };
  const actor = nativeConstructedView(session, 0);
  expect(actor.play.turnStep).toBe('precombatMain');
  expect(pending.options[Number(actor.play.passPriority)]?.type).toBe('passPriority');
  expect(actor.play.objectActions).toContainEqual({
    oid: state.players[0].hand[0],
    category: 'cast',
    move: String(cast),
  });
  expect(actor.play.objectActions).toContainEqual({
    oid: state.players[0].hand[1],
    category: 'play',
    move: String(pending.options.findIndex((action) => action.type === 'playLand')),
  });
  expect(actor.play.seatActions).toContainEqual({ seat: 1, move: String(cast) });
  expect(actor.decision?.options[cast]?.targets).toEqual([{ oid: state.battlefield[0] }, { seat: 1 }]);
  expect(lookupObject(actor.state.objects, state.players[1].hand[0]!)).toBeUndefined();
  const opponent = nativeConstructedView(session, 1);
  expect(opponent.decision).toBeNull();
  expect(opponent.play.objectActions).toEqual([]);
  expect(opponent.play.seatActions).toEqual([]);
});
