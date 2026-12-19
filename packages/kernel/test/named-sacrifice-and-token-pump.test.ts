import { describe, expect, it } from 'vitest';
import { parseCard } from '@mtg/dsl';
import {
  hasKeyword,
  legalActions,
  lookupObject,
  pendingDecision,
  powerOf,
  reduce,
  reduceAll,
  scenario,
  toughnessOf,
  validateAction,
  type Action,
  type GameState,
} from '@mtg/kernel';
import { artifact, creature, instant, MOUNTAIN } from './cards';
import { oidOf } from './helpers';

const CAULDRON = artifact('Bubbling Probe', { generic: 2 }, [
  {
    kind: 'activated',
    cost: {
      mana: {},
      tapSelf: true,
      sacrificeMatching: { count: 1, filter: { cardTypes: ['creature'] }, named: 'Festering Newt' },
    },
    effects: [{ kind: 'gainLife', target: { kind: 'noTarget' }, amount: 4 }],
  },
]);

const EGG = parseCard({
  kind: 'creature',
  id: 'tst-dragon-egg-k',
  name: 'Egg Probe',
  rarity: 'uncommon',
  set: { code: 'TST', collectorNumber: 1 },
  manaCost: { generic: 2, R: 1 },
  colors: ['R'],
  subtypes: ['Dragon', 'Egg'],
  power: 0,
  toughness: 2,
  keywordAbilities: [{ kind: 'defender' }],
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfDies',
      printedSourceReference: 'thisCreature',
      effects: [
        {
          kind: 'createToken',
          count: 1,
          token: {
            quoteAbilities: true,
            inlineQuotedAbilities: true,
            name: 'Dragon',
            power: 2,
            toughness: 2,
            colors: ['R'],
            subtypes: ['Dragon'],
            keywords: ['flying'],
            abilities: [
              {
                kind: 'activated',
                cost: { mana: { R: 1 } },
                effects: [
                  { kind: 'pumpUntilEndOfTurn', power: 1, toughness: 0, target: { kind: 'selfCreature' } },
                ],
              },
            ],
          },
        },
      ],
    },
  ],
} as never);

function sacrificeOptions(state: GameState, source: string) {
  return legalActions(state).filter(
    (action): action is Extract<Action, { type: 'activateAbility' }> =>
      action.type === 'activateAbility' && action.oid === source,
  );
}

describe('a sacrifice cost naming a card', () => {
  it('offers only creatures with the printed name and none when no creature has it', () => {
    const newt = creature('Festering Newt', 1, 1);
    const bear = creature('Grizzly Probe', 2, 2);
    const withNewt = scenario({
      battlefield: [
        { card: CAULDRON, controller: 0 },
        { card: newt, controller: 0 },
        { card: bear, controller: 0 },
      ],
    }).state;
    const cauldron = oidOf(withNewt, CAULDRON.name);
    expect(sacrificeOptions(withNewt, cauldron).map((action) => action.sacrifices)).toEqual([
      [oidOf(withNewt, 'Festering Newt')],
    ]);
    expect(
      validateAction(withNewt, {
        type: 'activateAbility',
        player: 0,
        oid: cauldron,
        abilityIndex: 0,
        targets: [null],
        sacrifices: [oidOf(withNewt, 'Grizzly Probe')],
      }),
    ).toBe(
      `${oidOf(withNewt, 'Grizzly Probe')} does not match a permanent you control permitted by this sacrifice cost`,
    );

    const withoutNewt = scenario({
      battlefield: [
        { card: CAULDRON, controller: 0 },
        { card: bear, controller: 0 },
      ],
    }).state;
    expect(sacrificeOptions(withoutNewt, oidOf(withoutNewt, CAULDRON.name))).toEqual([]);
  });

  it('does not offer a creature an opponent controls that has the name', () => {
    const state = scenario({
      battlefield: [
        { card: CAULDRON, controller: 0 },
        { card: creature('Festering Newt', 1, 1), controller: 1 },
      ],
    }).state;
    expect(sacrificeOptions(state, oidOf(state, CAULDRON.name))).toEqual([]);
  });

  it('pays by sacrificing the named creature, taps the source and gains 4 life', () => {
    const state = scenario({
      battlefield: [
        { card: CAULDRON, controller: 0 },
        { card: creature('Festering Newt', 1, 1), controller: 0 },
      ],
    }).state;
    const newt = oidOf(state, 'Festering Newt');
    const action = sacrificeOptions(state, oidOf(state, CAULDRON.name))[0];
    if (action === undefined) throw new Error('named sacrifice was not offered');
    let current = reduce(state, action).state;
    expect(lookupObject(current.objects, newt)?.zone).toBe('graveyard');
    expect(current.stack).toHaveLength(1);
    const life = current.players[0].life;
    for (let guard = 0; guard < 4 && current.stack.length > 0; guard += 1) {
      const decision = pendingDecision(current);
      if (decision?.kind !== 'priority') throw new Error('ability lost priority');
      current = reduce(current, { type: 'passPriority', player: decision.player }).state;
    }
    expect(current.players[0].life).toBe(life + 4);
  });
});

describe('a created token with a quoted self-pump', () => {
  it('makes a flying 2/2 Dragon whose own {R} ability gives it +1/+0 until end of turn', () => {
    const start = scenario({
      battlefield: [
        { card: MOUNTAIN, controller: 0 },
        { card: EGG, controller: 0 },
      ],
      hands: [
        [instant('Zap Probe', [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }], { R: 1 })],
        [],
      ],
    });
    const cast = reduce(start.state, {
      type: 'castSpell',
      player: 0,
      oid: start.state.players[0].hand[0] ?? '',
      targets: [{ kind: 'permanent', oid: oidOf(start.state, EGG.name) }],
    });
    const done = reduceAll(cast.state, [
      { type: 'passPriority', player: 0 },
      { type: 'passPriority', player: 1 },
      { type: 'passPriority', player: 0 },
      { type: 'passPriority', player: 1 },
    ]).state;
    const dragon = oidOf(done, 'Dragon');
    expect(lookupObject(done.objects, dragon)?.token).toBe(true);
    expect(lookupObject(done.objects, dragon)?.controller).toBe(0);
    expect(powerOf(done, dragon)).toBe(2);
    expect(toughnessOf(done, dragon)).toBe(2);
    expect(hasKeyword(done, dragon, 'flying')).toBe(true);

    const funded: GameState = {
      ...done,
      players: [{ ...done.players[0], pool: { ...done.players[0].pool, R: 2 } }, done.players[1]],
    };
    const pumps = legalActions(funded).filter(
      (action): action is Extract<Action, { type: 'activateAbility' }> =>
        action.type === 'activateAbility' && action.oid === dragon,
    );
    expect(pumps).toHaveLength(1);
    let current = funded;
    for (const _ of [1, 2]) {
      const pump = legalActions(current).find(
        (action) => action.type === 'activateAbility' && action.oid === dragon,
      );
      if (pump === undefined) throw new Error('pump was not offered');
      current = reduce(current, pump).state;
      for (let guard = 0; guard < 4 && current.stack.length > 0; guard += 1) {
        const decision = pendingDecision(current);
        if (decision?.kind !== 'priority') throw new Error('ability lost priority');
        current = reduce(current, { type: 'passPriority', player: decision.player }).state;
      }
    }
    expect(powerOf(current, dragon)).toBe(4);
    expect(toughnessOf(current, dragon)).toBe(2);
  });
});
