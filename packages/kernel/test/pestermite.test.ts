import { describe, expect, it } from 'vitest';
import {
  beginTrace,
  collectTriggers,
  legalActions,
  lookupObject,
  pendingDecision,
  putTriggersOnStack,
  reduce,
  resolveTop,
  scenario,
  settle,
  type GameState,
  type Trace,
} from '@mtg/kernel';
import { parseCard, renderOracleText, type CardInput } from '@mtg/dsl';
import { creature } from './cards';
import { oidOf } from './helpers';

const PESTERMITE = parseCard({
  kind: 'creature',
  id: 'pestermite-probe',
  name: 'Pestermite',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 7 },
  manaCost: { generic: 2, U: 1 },
  colors: ['U'],
  subtypes: ['Faerie', 'Rogue'],
  keywords: ['flying'],
  power: 2,
  toughness: 1,
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfEnters',
      effects: [{ kind: 'tapOrUntapPermanent', target: { kind: 'targetPermanent' } }],
    },
  ],
} as unknown as CardInput);
const OTHER = creature('Bystander', 2, 2);

function resolveEntry(tapped: boolean): { state: GameState; target: string } {
  const opened = scenario({
    battlefield: [
      { card: PESTERMITE, controller: 0 },
      { card: OTHER, controller: 1, tapped },
    ],
  });
  const source = oidOf(opened.state, PESTERMITE.name);
  const target = oidOf(opened.state, OTHER.name);
  const scan: Trace = {
    state: opened.state,
    events: [{ type: 'permanentEntered', oid: source, controller: 0 }],
    eventStates: [opened.state],
  };
  const stacked = settle(putTriggersOnStack(beginTrace(opened.state), collectTriggers(scan, 0)));
  const decision = pendingDecision(stacked.state);
  if (decision?.kind !== 'triggerTargets') throw new Error('no target prompt');
  const aim = decision.options.find(
    (action) =>
      action.type === 'chooseTriggerTargets' &&
      action.targets[0]?.kind === 'permanent' &&
      action.targets[0].oid === target,
  );
  if (aim === undefined) throw new Error('target not offered');
  const aimed = reduce(stacked.state, aim);
  return { state: resolveTop(aimed).state, target };
}

describe('Pestermite: "you may tap or untap target permanent"', () => {
  it('prints the Oracle sentence', () => {
    expect(renderOracleText(PESTERMITE)).toContain(
      'When Pestermite enters the battlefield, you may tap or untap target permanent.',
    );
  });

  it.each([
    [false, 'tap', true],
    [true, 'untap', false],
    [true, 'decline', true],
    [false, 'decline', false],
  ] as const)('target tapped=%s, choice %s leaves tapped=%s', (tapped, choice, expected) => {
    const { state, target } = resolveEntry(tapped);
    expect(legalActions(state).filter((move) => move.type !== 'concede')).toEqual(
      ['tap', 'untap', 'decline'].map((option) => ({ type: 'chooseTapOrUntap', player: 0, choice: option })),
    );
    const done = reduce(state, { type: 'chooseTapOrUntap', player: 0, choice });
    expect(lookupObject(done.state.objects, target)?.tapped).toBe(expected);
  });
});
