import { describe, expect, it } from 'vitest';
import { parseCard, type Card } from '@mtg/dsl';
import {
  beginTrace,
  characteristicsOf,
  controllerOf,
  legalActions,
  lookupObject,
  moveObject,
  pendingDecision,
  powerOf,
  reduce,
  scenario,
  type Action,
  type GameState,
  type ObjectId,
  type ReduceResult,
} from '@mtg/kernel';
import { controlledBy, onlyObject, withContinuous } from './continuous-helpers';
import { creature, MOUNTAIN, SWAMP } from './cards';
import { oidOf } from './helpers';

const OLIVIA = parseCard({
  kind: 'creature',
  id: 'isd-olivia',
  name: 'Olivia Voldaren',
  rarity: 'mythic',
  set: { code: 'ISD', collectorNumber: 215 },
  colors: ['B', 'R'],
  manaCost: { generic: 2, B: 1, R: 1 },
  supertypes: ['legendary'],
  subtypes: ['Vampire'],
  power: 3,
  toughness: 3,
  keywords: ['flying'],
  abilities: [
    {
      kind: 'activated',
      cost: { mana: { generic: 1, R: 1 } },
      effects: [
        { kind: 'dealDamage', amount: 1, target: { kind: 'targetCreature', excludeSource: true } },
        { kind: 'addSubtype', subtype: 'Vampire', target: { kind: 'thatCreature' } },
        { kind: 'putCounters', counter: 'plusOnePlusOne', count: 1, target: { kind: 'selfCreature' } },
      ],
    },
    {
      kind: 'activated',
      cost: { mana: { generic: 3, B: 2 } },
      effects: [
        {
          kind: 'gainControl',
          duration: 'whileYouControlSource',
          target: { kind: 'targetCreature', filter: { subtypes: ['Vampire'] } },
        },
      ],
    },
  ],
});

const BEAR = creature('Grizzly Bear', 3, 3, { subtypes: ['Bear'] });
const LEECH = creature('Ordinary Leech', 2, 2, { subtypes: ['Vampire'] });

function lands(): { card: Card; controller: 0 }[] {
  return [SWAMP, SWAMP, MOUNTAIN, MOUNTAIN, MOUNTAIN].map((card) => ({ card, controller: 0 as const }));
}

function activations(state: GameState, source: ObjectId, abilityIndex: number) {
  return legalActions(state).filter(
    (action): action is Extract<Action, { type: 'activateAbility' }> =>
      action.type === 'activateAbility' && action.oid === source && action.abilityIndex === abilityIndex,
  );
}

function aimed(state: GameState, source: ObjectId, abilityIndex: number, target: ObjectId) {
  const action = activations(state, source, abilityIndex).find(
    (candidate) => candidate.targets[0]?.kind === 'permanent' && candidate.targets[0].oid === target,
  );
  if (action === undefined) throw new Error('the activation was not offered');
  return action;
}

function resolve(start: ReduceResult): ReduceResult {
  let current = start;
  for (let guard = 0; guard < 6 && current.state.stack.length > 0; guard += 1) {
    const decision = pendingDecision(current.state);
    if (decision?.kind !== 'priority') throw new Error('no priority while resolving');
    const next = reduce(current.state, { type: 'passPriority', player: decision.player });
    current = { state: next.state, events: [...current.events, ...next.events] };
  }
  return current;
}

function board(): ReduceResult {
  return scenario({
    battlefield: [
      { card: OLIVIA, controller: 0 },
      { card: BEAR, controller: 1 },
      { card: LEECH, controller: 1 },
      ...lands(),
    ],
  });
}

function activate(start: ReduceResult, ability: number, targetName: string): ReduceResult {
  const source = oidOf(start.state, 'Olivia Voldaren');
  const action = aimed(start.state, source, ability, oidOf(start.state, targetName));
  const next = reduce(start.state, action);
  return resolve({ state: next.state, events: [...start.events, ...next.events] });
}

describe('Olivia Voldaren {1}{R}: ping, tag, grow', () => {
  it('deals 1 damage, adds Vampire in addition to other types, and puts one +1/+1 counter on Olivia', () => {
    const start = board();
    const bear = oidOf(start.state, 'Grizzly Bear');
    const done = activate(start, 0, 'Grizzly Bear');
    expect(lookupObject(done.state.objects, bear)?.damage).toBe(1);
    expect(characteristicsOf(done.state, bear).subtypes).toEqual(['Bear', 'Vampire']);
    expect(powerOf(done.state, oidOf(done.state, 'Olivia Voldaren'))).toBe(4);
  });

  it('never offers Olivia herself as the target of "another target creature"', () => {
    const start = board();
    const olivia = oidOf(start.state, 'Olivia Voldaren');
    const targets = activations(start.state, olivia, 0).flatMap((action) =>
      action.targets.flatMap((target) => (target?.kind === 'permanent' ? [target.oid] : [])),
    );
    expect(targets).not.toContain(olivia);
    expect(new Set(targets)).toEqual(
      new Set([oidOf(start.state, 'Grizzly Bear'), oidOf(start.state, 'Ordinary Leech')]),
    );
  });

  it('lets a creature damaged to death die while Olivia still grows', () => {
    const start = scenario({
      battlefield: [
        { card: OLIVIA, controller: 0 },
        { card: creature('Frail Rat', 1, 1, { subtypes: ['Rat'] }), controller: 1 },
        ...lands(),
      ],
    });
    const done = activate(start, 0, 'Frail Rat');
    expect(
      done.state.battlefield.some((oid) => lookupObject(done.state.objects, oid)?.card.name === 'Frail Rat'),
    ).toBe(false);
    expect(powerOf(done.state, oidOf(done.state, 'Olivia Voldaren'))).toBe(4);
  });
});

describe('Olivia Voldaren {3}{B}{B}: control for as long as you control her', () => {
  it('offers only Vampires and takes control of the chosen one', () => {
    const start = board();
    const olivia = oidOf(start.state, 'Olivia Voldaren');
    const targets = activations(start.state, olivia, 1).flatMap((action) =>
      action.targets.flatMap((target) => (target?.kind === 'permanent' ? [target.oid] : [])),
    );
    expect(new Set(targets)).toEqual(new Set([olivia, oidOf(start.state, 'Ordinary Leech')]));
    const done = activate(start, 1, 'Ordinary Leech');
    expect(controllerOf(done.state, oidOf(done.state, 'Ordinary Leech'))).toBe(0);
  });

  it('returns the creature when Olivia leaves the battlefield', () => {
    const start = board();
    const done = activate(start, 1, 'Ordinary Leech');
    const leech = oidOf(done.state, 'Ordinary Leech');
    const gone = moveObject(beginTrace(done.state), oidOf(done.state, 'Olivia Voldaren'), 'graveyard');
    expect(controllerOf(gone.state, leech)).toBe(1);
  });

  it('returns the creature when an opponent takes Olivia', () => {
    const start = board();
    const done = activate(start, 1, 'Ordinary Leech');
    const leech = oidOf(done.state, 'Ordinary Leech');
    const olivia = oidOf(done.state, 'Olivia Voldaren');
    const stolen = withContinuous(done.state, [
      controlledBy(onlyObject(olivia), 1, { ts: done.state.nextId + 100 }),
    ]);
    expect(controllerOf(stolen, olivia)).toBe(1);
    expect(controllerOf(stolen, leech)).toBe(1);
  });
});
