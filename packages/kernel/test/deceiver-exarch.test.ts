import { describe, expect, it } from 'vitest';
import { parseCard, type CardInput } from '@mtg/dsl';
import {
  beginTrace,
  collectTriggers,
  lookupObject,
  pendingDecision,
  putTriggersOnStack,
  reduce,
  resolveTop,
  scenario,
  settle,
  type Action,
  type GameState,
  type Trace,
} from '@mtg/kernel';
import { artifact } from './cards';
import { oidOf } from './helpers';

const EXARCH = parseCard({
  kind: 'creature',
  id: 'deceiver-exarch-kernel',
  name: 'Deceiver Exarch',
  rarity: 'uncommon',
  set: { code: 'TST', collectorNumber: 3 },
  manaCost: { generic: 2, U: 1 },
  colors: ['U'],
  subtypes: ['Cleric'],
  keywords: ['flying'],
  power: 1,
  toughness: 4,
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfEnters',
      effects: [],
      modes: [
        { effects: [{ kind: 'untapPermanent', target: { kind: 'targetPermanentYouControl' } }] },
        { effects: [{ kind: 'tapPermanent', target: { kind: 'targetPermanentOpponentControls' } }] },
      ],
    },
  ],
} as unknown as CardInput);
const MINE = artifact('My Relic');
const THEIRS = artifact('Their Relic');

function open(mineTapped: boolean, theirsTapped: boolean): GameState {
  return scenario({
    battlefield: [
      { card: EXARCH, controller: 0 },
      { card: MINE, controller: 0, tapped: mineTapped },
      { card: THEIRS, controller: 1, tapped: theirsTapped },
    ],
  }).state;
}

function atModeChoice(state: GameState, mode: 0 | 1) {
  const source = oidOf(state, EXARCH.name);
  const scan: Trace = {
    state,
    events: [{ type: 'permanentEntered', oid: source, controller: 0 }],
    eventStates: [state],
  };
  const stacked = settle(putTriggersOnStack(beginTrace(state), collectTriggers(scan, 0)));
  const asked = pendingDecision(stacked.state);
  if (asked?.kind !== 'triggerMode') throw new Error('mode was not asked');
  const pick = asked.options.find((a) => a.type === 'chooseTriggerMode' && a.mode === mode);
  if (pick === undefined) throw new Error('mode not offered');
  const moded = reduce(stacked.state, pick);
  const aim = pendingDecision(moded.state);
  if (aim?.kind !== 'triggerTargets') throw new Error('targets were not asked');
  return { moded, aim };
}

function legalTargetOids(options: readonly Action[]): string[] {
  return options.flatMap((a) =>
    a.type === 'chooseTriggerTargets' && a.targets[0]?.kind === 'permanent' ? [a.targets[0].oid] : [],
  );
}

describe('Deceiver Exarch: choose one — untap target permanent you control; tap target permanent an opponent controls', () => {
  it('mode 1 offers only permanents its controller controls, never the opponent’s, and untaps the one chosen', () => {
    const state = open(true, true);
    const mine = oidOf(state, MINE.name);
    const theirs = oidOf(state, THEIRS.name);
    const { moded, aim } = atModeChoice(state, 0);
    const legal = legalTargetOids(aim.options);

    expect(legal).toContain(mine);
    expect(legal).not.toContain(theirs);

    const pick = aim.options.find(
      (a) =>
        a.type === 'chooseTriggerTargets' && a.targets[0]?.kind === 'permanent' && a.targets[0].oid === mine,
    );
    if (pick === undefined) throw new Error('own relic not offered');
    const done = resolveTop(reduce(moded.state, pick)).state;
    expect(lookupObject(done.objects, mine)?.tapped).toBe(false);
    expect(lookupObject(done.objects, theirs)?.tapped).toBe(true);
  });

  it('mode 2 offers only permanents an opponent controls, never its own, and taps the one chosen', () => {
    const state = open(false, false);
    const mine = oidOf(state, MINE.name);
    const theirs = oidOf(state, THEIRS.name);
    const { moded, aim } = atModeChoice(state, 1);
    const legal = legalTargetOids(aim.options);

    expect(legal).toContain(theirs);
    expect(legal).not.toContain(mine);
    expect(legal).not.toContain(oidOf(state, EXARCH.name));

    const pick = aim.options.find(
      (a) =>
        a.type === 'chooseTriggerTargets' &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === theirs,
    );
    if (pick === undefined) throw new Error('their relic not offered');
    const done = resolveTop(reduce(moded.state, pick)).state;
    expect(lookupObject(done.objects, theirs)?.tapped).toBe(true);
    expect(lookupObject(done.objects, mine)?.tapped).toBe(false);
  });
});
