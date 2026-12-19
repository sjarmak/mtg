import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, type CardInput } from '@mtg/dsl';
import {
  legalActions,
  pendingDecision,
  reduce,
  reduceAll,
  scenario,
  type GameState,
  type PlayerId,
} from '@mtg/kernel';
import { creature, lands, SWAMP } from './cards';

const collector = (): CardInput =>
  ({
    kind: 'creature',
    id: 'tst-tithe-collector',
    name: 'Tithe Collector',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 27 },
    manaCost: { generic: 1 },
    colors: [],
    power: 1,
    toughness: 1,
    abilities: [
      {
        kind: 'triggered',
        condition: 'structured',
        event: { kind: 'casts', subject: { controller: 'you', filter: {} } },
        printedKeyword: 'extort',
        optional: true,
        optionalControllerPayment: { cost: { hybrid: { 'W/B': 1 } } },
        effects: [
          { kind: 'loseLife', amount: 1, players: 'eachOpponent', target: { kind: 'noTarget' } },
          { kind: 'gainLife', amount: { kind: 'lifeLostThisResolution' }, target: { kind: 'noTarget' } },
        ],
      },
    ],
  }) as unknown as CardInput;

const play = (answer: boolean): GameState => {
  const start = scenario({
    active: 0,
    battlefield: [
      ...lands(SWAMP, 2).map((c) => ({ card: c, controller: 0 as PlayerId })),
      { card: parseCard(collector()), controller: 0 },
    ],
    hands: [[creature('Bear', 2, 2)], []],
  }).state;
  let state = reduce(
    start,
    legalActions(start).find((a) => a.type === 'castSpell')!,
  ).state;
  for (let guard = 0; guard < 20; guard += 1) {
    const decision = pendingDecision(state);
    if (decision === null) break;
    if (decision.kind === 'optionalTrigger') {
      state = reduce(
        state,
        legalActions(state).find((a) => 'accept' in a && a.accept === answer)!,
      ).state;
    } else if (decision.kind === 'priority') {
      state = reduceAll(state, [{ type: 'passPriority', player: decision.player }]).state;
      if (state.stack.length === 0) break;
    } else break;
  }
  return state;
};

describe('Extort (CR 702.101a)', () => {
  it('prints the keyword line', () => {
    expect(renderOracleText(parseCard(collector()))).toContain(
      'Extort (Whenever you cast a spell, you may pay {W/B}. If you do, each opponent loses 1 life and you gain that much life.)',
    );
  });

  it('paying drains one life; declining does nothing', () => {
    const paid = play(true);
    const declined = play(false);
    expect(paid.players[1].life).toBe(declined.players[1].life - 1);
    expect(paid.players[0].life).toBe(declined.players[0].life + 1);
  });
});
