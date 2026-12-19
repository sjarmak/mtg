import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, safeParseCard, type CardInput } from '@mtg/dsl';
import {
  getObject,
  legalActions,
  reduce,
  reduceAll,
  scenario,
  type GameState,
  type PlayerId,
} from '@mtg/kernel';
import { artifact, creature, instant, lands, MOUNTAIN } from './cards';

const catacombs = (players: string | undefined = 'eachPlayer'): CardInput =>
  ({
    kind: 'sorcery',
    id: 'tst-empty-the-catacombs',
    name: 'Empty the Catacombs',
    rarity: 'rare',
    set: { code: 'TST', collectorNumber: 22 },
    manaCost: { generic: 1 },
    colors: [],
    effects: [
      {
        kind: 'returnFromGraveyard',
        scope: 'creatureCardsInPlayerGraveyard',
        destination: 'hand',
        ...(players === undefined ? {} : { players }),
        target: { kind: 'noTarget' },
      },
    ],
  }) as unknown as CardInput;

const names = (state: GameState, player: PlayerId, zone: 'hand' | 'graveyard') =>
  state.players[player][zone].map((oid) => getObject(state, oid).card.name).sort();

describe('Empty the Catacombs: each player returns their own creature cards to their hand', () => {
  it('prints the Oracle sentence', () => {
    expect(renderOracleText(parseCard(catacombs()))).toContain(
      'Each player returns all creature cards from their graveyard to their hand.',
    );
  });

  it('refuses the sweep on a target or a battlefield return', () => {
    const bad = catacombs() as unknown as { effects: { target: object; destination?: string }[] };
    bad.effects[0]!.target = { kind: 'targetPlayer' };
    expect(safeParseCard(bad).ok).toBe(false);
  });

  it('each seat gets back exactly its own creature cards and leaves the rest', () => {
    const start = scenario({
      active: 0,
      battlefield: lands(MOUNTAIN, 1).map((c) => ({ card: c, controller: 0 as PlayerId })),
      hands: [[parseCard(catacombs())], []],
      graveyards: [
        [creature('Mine Bear', 2, 2), artifact('Mine Relic')],
        [
          creature('Their Wolf', 3, 3),
          creature('Their Ox', 2, 4),
          instant('Their Spell', [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }]),
        ],
      ],
    }).state;
    const cast = legalActions(start).find((a) => a.type === 'castSpell')!;
    const done = reduceAll(reduce(start, cast).state, [
      { type: 'passPriority', player: 0 },
      { type: 'passPriority', player: 1 },
    ]).state;
    expect(names(done, 0, 'hand')).toEqual(['Mine Bear']);
    expect(names(done, 1, 'hand')).toEqual(['Their Ox', 'Their Wolf']);
    expect(names(done, 0, 'graveyard')).toEqual(['Empty the Catacombs', 'Mine Relic']);
    expect(names(done, 1, 'graveyard')).toEqual(['Their Spell']);
  });
});
