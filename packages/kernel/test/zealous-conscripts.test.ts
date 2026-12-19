import { describe, expect, it } from 'vitest';
import {
  beginTrace,
  collectTriggers,
  controllerOf,
  lookupObject,
  pendingDecision,
  putTriggersOnStack,
  reduce,
  resolveTop,
  scenario,
  settle,
  type Trace,
} from '@mtg/kernel';
import { parseCard, type CardInput } from '@mtg/dsl';
import { artifact } from './cards';
import { oidOf } from './helpers';

const CONSCRIPTS = parseCard({
  kind: 'creature',
  id: 'zealous-conscripts-kernel',
  name: 'Zealous Conscripts',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 2 },
  manaCost: { generic: 4, R: 1 },
  colors: ['R'],
  subtypes: ['Human', 'Warrior'],
  keywords: ['haste'],
  power: 3,
  toughness: 3,
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfEnters',
      effects: [
        { kind: 'gainControlUntilEndOfTurn', target: { kind: 'targetPermanent' } },
        { kind: 'untapPermanent', target: { kind: 'thatCreature' } },
      ],
    },
  ],
} as unknown as CardInput);
const RELIC = artifact('Opposing Relic');

describe('Zealous Conscripts', () => {
  it('takes a tapped noncreature permanent until end of turn and untaps it', () => {
    const opened = scenario({
      battlefield: [
        { card: CONSCRIPTS, controller: 0 },
        { card: RELIC, controller: 1, tapped: true },
      ],
    });
    const source = oidOf(opened.state, CONSCRIPTS.name);
    const relic = oidOf(opened.state, RELIC.name);
    const scan: Trace = {
      state: opened.state,
      events: [{ type: 'permanentEntered', oid: source, controller: 0 }],
      eventStates: [opened.state],
    };
    const stacked = settle(putTriggersOnStack(beginTrace(opened.state), collectTriggers(scan, 0)));
    const decision = pendingDecision(stacked.state);
    if (decision?.kind !== 'triggerTargets') throw new Error('no target prompt');
    const aim = decision.options.find(
      (a) =>
        a.type === 'chooseTriggerTargets' && a.targets[0]?.kind === 'permanent' && a.targets[0].oid === relic,
    );
    if (aim === undefined) throw new Error('artifact not targetable');
    const done = resolveTop(reduce(stacked.state, aim)).state;
    expect(controllerOf(done, relic)).toBe(0);
    expect(lookupObject(done.objects, relic)?.tapped).toBe(false);
  });
});
