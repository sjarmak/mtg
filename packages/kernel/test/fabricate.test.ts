import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, type CardInput } from '@mtg/dsl';
import {
  counterCount,
  getObject,
  beginTrace,
  legalActions,
  moveObject,
  pendingDecision,
  reduce,
  reduceAll,
  scenario,
  type GameState,
  type PlayerId,
} from '@mtg/kernel';
import { lands, MOUNTAIN } from './cards';

const SERVO = {
  identity: 'servo-1-1',
  name: 'Servo',
  power: 1,
  toughness: 1,
  colors: [],
  subtypes: ['Servo'],
  artifact: true,
  keywords: [],
};

const fabricator = (n: number, printedKeyword?: 'fabricate'): CardInput =>
  ({
    kind: 'creature',
    id: 'tst-fabricator',
    name: 'Bolt Fabricator',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 20 },
    manaCost: { generic: 2 },
    colors: [],
    power: 2,
    toughness: 2,
    abilities: [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        printedSourceReference: 'thisCreature',
        optional: true,
        ...(printedKeyword === undefined ? {} : { printedKeyword }),
        effects: [
          { kind: 'putCounters', counter: 'plusOnePlusOne', count: n, target: { kind: 'selfCreature' } },
        ],
        declinedEffects: [{ kind: 'createToken', count: n, token: SERVO }],
      },
    ],
  }) as unknown as CardInput;

function afterEntering(answer: boolean, n: number): GameState {
  const start = scenario({
    active: 0,
    battlefield: lands(MOUNTAIN, 2).map((c) => ({ card: c, controller: 0 as PlayerId })),
    hands: [[parseCard(fabricator(n))], []],
  }).state;
  let current = reduce(
    start,
    legalActions(start).find((a) => a.type === 'castSpell')!,
  ).state;
  for (let guard = 0; guard < 20; guard += 1) {
    const decision = pendingDecision(current);
    if (decision === null) break;
    if (decision.kind === 'optionalTrigger') {
      const choice = legalActions(current).find((a) => 'accept' in a && a.accept === answer);
      if (choice === undefined) throw new Error('no optional answer offered');
      current = reduce(current, choice).state;
      continue;
    }
    if (decision.kind !== 'priority') break;
    current = reduceAll(current, [{ type: 'passPriority', player: decision.player }]).state;
  }
  return current;
}

const bodies = (state: GameState, name: string) =>
  state.battlefield.filter((id) => getObject(state, id).card.name === name);

describe('Fabricate N (CR 702.123a)', () => {
  it("renders the may and if-you-don't sentences", () => {
    expect(renderOracleText(parseCard(fabricator(2)))).toContain(
      "When this creature enters, you may put two +1/+1 counters on it. If you don't, create two 1/1 colorless Servo artifact creature tokens.",
    );
  });

  it('accepting puts N counters on it and makes no Servo', () => {
    const state = afterEntering(true, 2);
    const self = bodies(state, 'Bolt Fabricator')[0]!;
    expect(counterCount(getObject(state, self).counters, 'plusOnePlusOne')).toBe(2);
    expect(bodies(state, 'Servo')).toHaveLength(0);
  });

  it('declining makes N Servos and no counters', () => {
    const state = afterEntering(false, 2);
    const self = bodies(state, 'Bolt Fabricator')[0]!;
    expect(counterCount(getObject(state, self).counters, 'plusOnePlusOne')).toBe(0);
    expect(bodies(state, 'Servo')).toHaveLength(2);
  });

  it('accepting after the creature left the battlefield makes the Servos instead (rulings on Fabricate)', () => {
    const start = scenario({
      active: 0,
      battlefield: lands(MOUNTAIN, 2).map((c) => ({ card: c, controller: 0 as PlayerId })),
      hands: [[parseCard(fabricator(2))], []],
    }).state;
    let current = reduce(
      start,
      legalActions(start).find((a) => a.type === 'castSpell')!,
    ).state;
    for (let guard = 0; guard < 20 && pendingDecision(current)?.kind !== 'optionalTrigger'; guard += 1) {
      current = reduceAll(current, [
        { type: 'passPriority', player: pendingDecision(current)!.player },
      ]).state;
    }
    expect(pendingDecision(current)?.kind).toBe('optionalTrigger');
    const self = bodies(current, 'Bolt Fabricator')[0]!;
    const removed = moveObject(beginTrace(current), self, 'graveyard').state;
    const accept = legalActions(removed).find((a) => 'accept' in a && a.accept === true)!;
    const done = reduce(removed, accept).state;
    expect(bodies(done, 'Servo')).toHaveLength(2);
    expect(bodies(done, 'Bolt Fabricator')).toHaveLength(0);
  });

  it.each([
    [
      1,
      'Fabricate 1 (When this creature enters, put a +1/+1 counter on it or create a 1/1 colorless Servo artifact creature token.)',
    ],
    [
      2,
      'Fabricate 2 (When this creature enters, put two +1/+1 counters on it or create two 1/1 colorless Servo artifact creature tokens.)',
    ],
    [
      3,
      'Fabricate 3 (When this creature enters, put three +1/+1 counters on it or create three 1/1 colorless Servo artifact creature tokens.)',
    ],
  ])('prints the keyword line for Fabricate %i', (n, line) => {
    expect(renderOracleText(parseCard(fabricator(n, 'fabricate')))).toContain(line);
  });
});
