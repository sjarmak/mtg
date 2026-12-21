/**
 * Soft-counter and Syncopate X selection policy for `greedyBot` and `strongBot`.
 *
 * Neither bot should cast Syncopate at X = 0 (an opponent can always pay {0}),
 * nor waste a soft counter when the opponent easily holds up enough open mana
 * to pay the tax. When the opponent is tapped low enough to counter, the bot
 * should choose the smallest lethal X = oppOpenMana + 1 rather than overpaying
 * or picking X = 0.
 */
import { describe, expect, it } from 'vitest';
import type { CardInput, InstantCard } from '@mtg/dsl';
import { basicLand, isCastable, mana, manaValue, parseCard } from '@mtg/dsl';
import type { Action, GameState } from '@mtg/kernel';
import {
  agentView,
  availableMana,
  pendingDecision,
  reduce,
  scenario,
  settleAgentAction,
  validateAction,
} from '@mtg/kernel';
import {
  DEFAULT_GREEDY_CONFIG,
  STRONG_BOT_CONFIG,
  decideGreedy,
  decideStrong,
  scoreEffectTargets,
} from '@mtg/sim';
import { creature, instant } from './cards';

const ISLAND = basicLand('Island', 'TST', 506);

const SYNCOPATE = parseCard({
  id: 'tst-syncopate',
  set: { code: 'TST', collectorNumber: 701 },
  rarity: 'uncommon',
  kind: 'instant',
  name: 'Syncopate',
  manaCost: { hasX: true, U: 1 },
  colors: ['U'],
  effects: [{ kind: 'counterSpell', unlessCost: { kind: 'chosenX' }, destination: 'exile' }],
} satisfies CardInput) as InstantCard;

const MANA_LEAK = parseCard({
  id: 'tst-mana-leak',
  set: { code: 'TST', collectorNumber: 702 },
  rarity: 'common',
  kind: 'instant',
  name: 'Mana Leak',
  manaCost: mana({ generic: 1, U: 1 }),
  colors: ['U'],
  effects: [{ kind: 'counterSpell', unlessCost: mana({ generic: 3 }) }],
} satisfies CardInput) as InstantCard;

const STUDY = instant(
  'Quick Study',
  [{ kind: 'drawCards', count: 2, target: { kind: 'noTarget' } }],
  { generic: 2, U: 1 },
  ['U'],
);

const HILL_GIANT = creature('Hill Giant', 3, 3, [], { generic: 3, R: 1 }, ['R']);
const BEAR = creature('Runeclaw Bear', 2, 2, [], { generic: 1, U: 1 }, ['U']);

function counterWindow(options: {
  readonly counterCard: InstantCard;
  readonly botIslands: number;
  readonly oppOpenIslands: number;
  readonly targetSpell?: ReturnType<typeof creature> | InstantCard;
  readonly targetTargets?: readonly ({ readonly kind: 'player'; readonly player: 0 | 1 } | null)[];
  readonly life?: readonly [number, number];
  readonly extraBotHand?: readonly ReturnType<typeof creature>[];
}): { readonly state: GameState; readonly targetOid: string; readonly counterOid: string } {
  const targetSpell = options.targetSpell ?? BEAR;
  const targetCost = isCastable(targetSpell) ? manaValue(targetSpell.manaCost) : 0;
  const start = scenario({
    active: 1,
    ...(options.life === undefined ? {} : { life: options.life }),
    battlefield: [
      ...Array.from({ length: options.botIslands }, () => ({ card: ISLAND, controller: 0 as const })),
      ...Array.from({ length: options.oppOpenIslands + targetCost }, () => ({
        card: ISLAND,
        controller: 1 as const,
      })),
    ],
    hands: [[options.counterCard, ...(options.extraBotHand ?? [])], [targetSpell]],
    libraries: [Array.from({ length: 12 }, () => ISLAND), Array.from({ length: 12 }, () => ISLAND)],
  });
  const counterOid = start.state.players[0].hand[0]!;
  const targetOid = start.state.players[1].hand[0]!;
  const castAction = pendingDecision(start.state)?.options.find(
    (action) =>
      action.type === 'castSpell' &&
      action.oid === targetOid &&
      (options.targetTargets === undefined ||
        JSON.stringify(action.targets) === JSON.stringify(options.targetTargets)),
  );
  if (castAction === undefined) {
    throw new Error('opponent could not cast target spell');
  }
  let state = reduce(start.state, castAction).state;
  state = reduce(state, { type: 'passPriority', player: 1 }).state;
  expect(availableMana(state, 1)).toBe(options.oppOpenIslands);
  return { state, targetOid, counterOid };
}

function askGreedy(state: GameState): Action {
  const decision = pendingDecision(state);
  if (decision === null) throw new Error('expected pending decision');
  const view = agentView(state, 0, decision, 'soft-counter-greedy', (candidate) =>
    settleAgentAction(state, candidate),
  );
  const action = decideGreedy(view, DEFAULT_GREEDY_CONFIG);
  expect(validateAction(state, action)).toBeNull();
  return action;
}

function askStrong(state: GameState, priorityCandidates?: number): Action {
  const decision = pendingDecision(state);
  if (decision === null) throw new Error('expected pending decision');
  const knowledge = {
    ownDeck: Array.from({ length: 20 }, () => ISLAND),
    opponentPool: [ISLAND, BEAR, STUDY, HILL_GIANT],
  };
  const view = agentView(state, 0, decision, 'soft-counter-strong', (candidate) =>
    settleAgentAction(state, candidate),
  );
  const config =
    priorityCandidates === undefined ? STRONG_BOT_CONFIG : { ...STRONG_BOT_CONFIG, priorityCandidates };
  const action = decideStrong(view, knowledge, config);
  expect(validateAction(state, action)).toBeNull();
  return action;
}

describe('soft-counter scoring and Syncopate X selection', () => {
  it('scores Syncopate X=0 and sub-lethal X negatively, and peaks at X = oppOpenMana + 1', () => {
    const { state, targetOid } = counterWindow({
      counterCard: SYNCOPATE,
      botIslands: 4,
      oppOpenIslands: 1,
    });
    const { cast, target, race } = DEFAULT_GREEDY_CONFIG;
    const scoreX = (x: number): number =>
      scoreEffectTargets(
        state,
        0,
        SYNCOPATE.effects,
        [{ kind: 'spell', oid: targetOid }],
        cast,
        target,
        race,
        x,
      );
    expect(scoreX(0)).toBeLessThan(0);
    expect(scoreX(1)).toBeLessThan(0);
    expect(scoreX(2)).toBeGreaterThan(0);
    expect(scoreX(3)).toBeGreaterThan(0);
    expect(scoreX(2)).toBeGreaterThan(scoreX(3));
  });

  it('refuses to cast Syncopate at X=0 or into 5 open mana for both greedyBot and strongBot', () => {
    const { state } = counterWindow({
      counterCard: SYNCOPATE,
      botIslands: 4,
      oppOpenIslands: 5,
      targetSpell: STUDY,
    });
    expect(askGreedy(state)).toEqual({ type: 'passPriority', player: 0 });
    expect(askStrong(state)).toEqual({ type: 'passPriority', player: 0 });
  });

  it('casts Syncopate for X = oppOpenMana + 1 when opponent is tapped low', () => {
    const { state, counterOid, targetOid } = counterWindow({
      counterCard: SYNCOPATE,
      botIslands: 4,
      oppOpenIslands: 1,
    });
    const expected = {
      type: 'castSpell',
      player: 0,
      oid: counterOid,
      targets: [{ kind: 'spell', oid: targetOid }],
      x: 2,
    };
    expect(askGreedy(state)).toMatchObject(expected);
    expect(askStrong(state)).toMatchObject(expected);
  });

  it('casts Syncopate for X = 1 (never X = 0) when opponent is completely tapped out', () => {
    const { state, counterOid, targetOid } = counterWindow({
      counterCard: SYNCOPATE,
      botIslands: 3,
      oppOpenIslands: 0,
    });
    const expected = {
      type: 'castSpell',
      player: 0,
      oid: counterOid,
      targets: [{ kind: 'spell', oid: targetOid }],
      x: 1,
    };
    expect(askGreedy(state)).toMatchObject(expected);
    expect(askStrong(state)).toMatchObject(expected);
  });

  it('preserves lethal Syncopate X = oppOpenMana + 1 under strongBot candidate cap without pruning behind X=0', () => {
    const flashThreat = parseCard({
      id: 'tst-flash-sentinel',
      set: { code: 'TST', collectorNumber: 703 },
      rarity: 'common',
      kind: 'creature',
      name: 'Flash Sentinel',
      manaCost: mana({ generic: 3, U: 1 }),
      colors: ['U'],
      power: 3,
      toughness: 3,
      keywordAbilities: [{ kind: 'flash' }],
    } satisfies CardInput);
    const lethalBolt = instant(
      'Lethal Bolt',
      [{ kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' } }],
      { generic: 1, U: 1 },
      ['U'],
    );
    // Greedy prefers Flash Sentinel (7.4 > 3.5) and taps out, dying to Lethal Bolt at 3 life.
    // Under a tight cap (priorityCandidates: 2), strongBot must keep Syncopate X=2 at the front
    // of the Syncopate bucket instead of pruning it behind X=0 or X=1.
    const { state, counterOid, targetOid } = counterWindow({
      counterCard: SYNCOPATE,
      botIslands: 4,
      oppOpenIslands: 1,
      targetSpell: lethalBolt,
      targetTargets: [{ kind: 'player', player: 0 }],
      life: [3, 20],
      extraBotHand: [flashThreat],
    });
    expect(askGreedy(state)).toMatchObject({ type: 'castSpell', oid: state.players[0].hand[1] });
    const strongChoice = askStrong(state, 2);
    expect(strongChoice).toMatchObject({
      type: 'castSpell',
      player: 0,
      oid: counterOid,
      targets: [{ kind: 'spell', oid: targetOid }],
      x: 2,
    });
  });

  it('respects fixed soft counters (Mana Leak) against opponent open mana', () => {
    const openBoard = counterWindow({
      counterCard: MANA_LEAK,
      botIslands: 2,
      oppOpenIslands: 3,
      targetSpell: STUDY,
    });
    expect(askGreedy(openBoard.state)).toEqual({ type: 'passPriority', player: 0 });
    expect(askStrong(openBoard.state)).toEqual({ type: 'passPriority', player: 0 });

    const tappedLowBoard = counterWindow({
      counterCard: MANA_LEAK,
      botIslands: 2,
      oppOpenIslands: 2,
      targetSpell: STUDY,
    });
    expect(askGreedy(tappedLowBoard.state)).toMatchObject({
      type: 'castSpell',
      oid: tappedLowBoard.counterOid,
    });
    expect(askStrong(tappedLowBoard.state)).toMatchObject({
      type: 'castSpell',
      oid: tappedLowBoard.counterOid,
    });
  });
});
