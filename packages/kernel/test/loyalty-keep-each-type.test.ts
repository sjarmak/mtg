import { describe, expect, it } from 'vitest';
import { parseCard, safeParseCard, type Card } from '@mtg/dsl';
import {
  beginTrace,
  legalActions,
  lookupObject,
  moveObject,
  pendingDecision,
  scenario,
  validateAction,
  type ReduceResult,
} from '@mtg/kernel';
import { apply, oidOf } from './helpers';
import { FOREST } from './cards';

const BASE = { rarity: 'rare', set: { code: 'TST', collectorNumber: 1 }, manaCost: {} };
const WALKER = parseCard({
  ...BASE,
  kind: 'planeswalker',
  id: 'keep-walker',
  name: 'Keep Walker',
  startingLoyalty: 10,
  abilities: [
    {
      kind: 'activated',
      cost: { mana: {} },
      loyaltyCost: -9,
      effects: [
        { kind: 'keepPermanentOfEachTypeThenSacrificeRest' },
        { kind: 'gainLife', amount: 3, target: { kind: 'noTarget' } },
      ],
    },
  ],
});

function permanent(index: number, mask: number) {
  return parseCard({
    ...BASE,
    id: `keep-${index}`,
    name: `Keep Body ${index}`,
    ...(mask === 1
      ? { kind: 'artifact' }
      : { kind: 'creature', power: 2, toughness: 2, ...(mask === 3 ? { artifact: true } : {}) }),
  });
}

function begin(seat: 0 | 1, cards: readonly Card[]) {
  let current = scenario({
    active: seat,
    libraries: [
      [FOREST, FOREST, FOREST, FOREST],
      [FOREST, FOREST, FOREST, FOREST],
    ],
    battlefield: [
      { card: WALKER, controller: seat },
      ...cards.map((card) => ({ card, controller: (1 - seat) as 0 | 1 })),
    ],
  });
  const activation = legalActions(current.state).find((action) => action.type === 'activateAbility');
  if (activation === undefined) throw new Error('no loyalty activation');
  current = apply(current, activation);
  for (let guard = 0; guard < 4; guard += 1) {
    const decision = pendingDecision(current.state);
    if (decision?.kind !== 'priority' || current.state.stack.length === 0) return current;
    current = apply(current, { type: 'passPriority', player: decision.player });
  }
  throw new Error('resolution never began');
}

function keep(current: ReduceResult, name: string) {
  const decision = pendingDecision(current.state);
  if (decision?.kind !== 'permanentToKeep') throw new Error('no keep choice');
  return apply(current, {
    type: 'choosePermanentToKeep',
    player: decision.player,
    oid: oidOf(current.state, name),
  });
}

describe('loyalty keep-one-per-present-type sacrifice', () => {
  it('exhaustively preserves exactly the union of independent artifact and creature choices', () => {
    for (const seat of [0, 1] as const)
      for (const a of [1, 2, 3])
        for (const b of [1, 2, 3])
          for (const c of [1, 2, 3]) {
            const masks = [a, b, c];
            const cards = masks.map((mask, index) => permanent(index, mask));
            const start = begin(seat, cards);
            const artifacts = cards.filter((_, index) => (masks[index]! & 1) !== 0);
            const creatures = cards.filter((_, index) => (masks[index]! & 2) !== 0);
            for (const artifact of artifacts.length === 0 ? [null] : artifacts)
              for (const creature of creatures.length === 0 ? [null] : creatures) {
                let current = start;
                if (artifact !== null) current = keep(current, artifact.name);
                if (creature !== null && artifact !== null) {
                  expect(current.state.battlefield).toEqual(start.state.battlefield);
                  expect(current.state.players[seat].life).toBe(20);
                }
                if (creature !== null) current = keep(current, creature.name);
                const kept = new Set([artifact?.id, creature?.id]);
                expect(
                  cards
                    .filter((card) =>
                      current.state.battlefield.some(
                        (oid) => lookupObject(current.state.objects, oid)?.card.id === card.id,
                      ),
                    )
                    .map((card) => card.id),
                ).toEqual(cards.filter((card) => kept.has(card.id)).map((card) => card.id));
                expect(current.state.players[seat].life).toBe(23);
                expect(pendingDecision(current.state)?.kind).toBe('priority');
              }
          }
  }, 60_000);

  it('offers only the affected controller, current printed type, and battlefield incarnation', () => {
    const start = begin(0, [permanent(0, 1), permanent(1, 2)]);
    const oid = oidOf(start.state, 'Keep Body 0');
    expect(validateAction(start.state, { type: 'choosePermanentToKeep', player: 0, oid })).not.toBeNull();
    expect(
      validateAction(start.state, {
        type: 'choosePermanentToKeep',
        player: 1,
        oid: oidOf(start.state, 'Keep Body 1'),
      }),
    ).not.toBeNull();
    expect(validateAction(start.state, { type: 'choosePermanentToKeep', player: 1, oid })).toBeNull();
    const moved = moveObject(beginTrace(start.state), oid, 'graveyard');
    const returned = moveObject(moved, oid, 'battlefield');
    expect(validateAction(returned.state, { type: 'choosePermanentToKeep', player: 1, oid })).not.toBeNull();
  });

  it('asks all six printed types in order and sacrifices the rest only after the final choice', () => {
    const types = ['artifact', 'battle', 'creature', 'enchantment', 'land', 'planeswalker'] as const;
    for (const seat of [0, 1] as const) {
      const cards = types.flatMap((kind) =>
        [0, 1].map((copy) =>
          parseCard({
            rarity: BASE.rarity,
            set: BASE.set,
            ...(kind === 'land' ? {} : { manaCost: {} }),
            kind,
            id: `keep-${kind}-${copy}`,
            name: `Keep ${kind} ${copy}`,
            ...(kind === 'creature' ? { power: 2, toughness: 2 } : {}),
            ...(kind === 'battle' ? { defense: 3 } : {}),
            ...(kind === 'planeswalker' ? { startingLoyalty: 2 } : {}),
            ...(kind === 'land' ? { producesMana: [] } : {}),
          }),
        ),
      );
      let current = begin(seat, cards);
      const original = current.state.battlefield;
      for (const cardType of types) {
        expect(current.state.battlefield).toEqual(original);
        expect(pendingDecision(current.state)).toMatchObject({
          kind: 'permanentToKeep',
          cardType,
          player: 1 - seat,
        });
        current = keep(current, `Keep ${cardType} 0`);
      }
      expect(current.state.battlefield).toHaveLength(7);
      for (const card of cards)
        expect(
          lookupObject(
            current.state.objects,
            original.find((oid) => lookupObject(current.state.objects, oid)?.card.id === card.id)!,
          )?.zone,
        ).toBe(card.name.endsWith('0') ? 'battlefield' : 'graveyard');
    }
  });

  it('sacrifices indestructible permanents simultaneously, including a dying death watcher', () => {
    const survivor = permanent(0, 2);
    const doomed = parseCard({ ...permanent(1, 2), keywordAbilities: [{ kind: 'indestructible' }] });
    const watcher = parseCard({
      ...permanent(2, 2),
      abilities: [
        {
          kind: 'triggered',
          condition: 'controlledCreatureDies',
          effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
        },
      ],
    });
    let current = keep(begin(0, [survivor, doomed, watcher]), survivor.name);
    for (let guard = 0; guard < 12 && current.state.stack.length > 0; guard += 1) {
      const decision = pendingDecision(current.state);
      if (decision?.kind !== 'priority') throw new Error('expected death-trigger priority');
      current = apply(current, { type: 'passPriority', player: decision.player });
    }
    expect(current.state.players[1].graveyard).toHaveLength(2);
    expect(current.state.players[1].hand).toHaveLength(2);
  });

  it('resolves an empty board without a choice and refuses configurable or targeted variants', () => {
    expect(begin(1, []).state.players[1].life).toBe(23);
    for (const extra of [
      { players: 'eachPlayer' },
      { target: { kind: 'targetPlayer' } },
      { types: ['creature'] },
    ])
      expect(
        safeParseCard({
          ...BASE,
          kind: 'sorcery',
          id: 'bad-keep',
          name: 'Bad Keep',
          effects: [{ kind: 'keepPermanentOfEachTypeThenSacrificeRest', ...extra }],
        }).ok,
      ).toBe(false);
  });
});
