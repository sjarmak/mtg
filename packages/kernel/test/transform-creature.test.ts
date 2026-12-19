/**
 * CR 701.28 transform for the closed transforming-creature subset: the same
 * permanent turns to its other face, an ability already on the stack when it
 * transformed does nothing (CR 701.28f), and the werewolf pair reads the
 * previous turn's casts (CR 603.4).
 */
import { parseCard, type Card } from '@mtg/dsl';
import {
  beginTrace,
  characteristicsOf,
  collectTriggers,
  eventsOfType,
  getObject,
  legalActions,
  moveObject,
  pendingDecision,
  putTriggersOnStack,
  resolveTop,
  scenario,
  untapObject,
  type Action,
  type GameState,
  type PlayerId,
  type ReduceResult,
  type Trace,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, instant } from './cards';
import { apply, oidOf } from './helpers';

const PROWLER = parseCard({
  kind: 'creature',
  id: 'tst-1-moss-prowler',
  name: 'Moss Prowler',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 1 },
  manaCost: { G: 1 },
  colors: ['G'],
  subtypes: ['Werewolf', 'Horror'],
  power: 2,
  toughness: 2,
  abilities: [{ kind: 'activated', cost: { mana: { generic: 1, G: 1 } }, transformSelf: true, effects: [] }],
  backFace: {
    kind: 'creature',
    name: 'Moss Devourer',
    colors: [],
    subtypes: ['Eldrazi', 'Werewolf'],
    keywords: ['flying'],
    power: 4,
    toughness: 4,
  },
});

function upkeep(lastTurnSpells: 'none' | 'twoOrMoreByOnePlayer') {
  return {
    kind: 'triggered' as const,
    condition: 'beginningOfEachPlayersUpkeep' as const,
    transformSelf: true as const,
    lastTurnSpells,
    effects: [],
  };
}

const TANNER = parseCard({
  kind: 'creature',
  id: 'tst-2-hamlet-tanner',
  name: 'Hamlet Tanner',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 2 },
  manaCost: { generic: 2, G: 1 },
  colors: ['G'],
  subtypes: ['Human', 'Werewolf'],
  power: 2,
  toughness: 2,
  abilities: [upkeep('none')],
  backFace: {
    kind: 'creature',
    name: 'Tanner of the Moon',
    colors: ['G'],
    subtypes: ['Werewolf'],
    keywords: ['trample'],
    power: 4,
    toughness: 3,
    abilities: [upkeep('twoOrMoreByOnePlayer')],
  },
});

const FORESTS = Array.from({ length: 4 }, () => ({ card: FOREST, controller: 0 as PlayerId }));

function activations(state: GameState): readonly Extract<Action, { type: 'activateAbility' }>[] {
  return legalActions(state).filter(
    (option): option is Extract<Action, { type: 'activateAbility' }> => option.type === 'activateAbility',
  );
}

function resolveAll(start: ReduceResult): ReduceResult {
  let current = start;
  for (let guard = 0; guard < 12 && current.state.stack.length > 0; guard += 1) {
    const decision = pendingDecision(current.state);
    if (decision === null || decision.kind !== 'priority') return current;
    current = apply(current, { type: 'passPriority', player: decision.player });
  }
  return current;
}

function upkeepTriggers(state: GameState): ReturnType<typeof collectTriggers> {
  const event = { type: 'stepBegan', turn: state.turn.number, step: 'upkeep', active: 0 } as const;
  const trace: Trace = { state, events: [event], eventStates: [state] };
  return collectTriggers(trace, 0);
}

function withPreviousTurn(state: GameState, previous: GameState['turn']['previousTurnSpells']): GameState {
  const { previousTurnSpells: _drop, ...turn } = state.turn;
  return { ...state, turn: previous === undefined ? turn : { ...turn, previousTurnSpells: previous } };
}

describe('transforming double-faced creatures', () => {
  it('transforms the same permanent in place and keeps its status', () => {
    const start = scenario({
      battlefield: [{ card: PROWLER, controller: 0, damage: 1, summoningSick: true }, ...FORESTS],
    });
    const oid = oidOf(start.state, 'Moss Prowler');
    const before = getObject(start.state, oid);
    const [activation] = activations(start.state);
    if (activation === undefined) throw new Error('the transform activation was not offered');
    const done = resolveAll(apply({ state: start.state, events: [] }, activation));
    expect(eventsOfType(done.events, 'permanentTransformed')).toEqual([
      { type: 'permanentTransformed', oid, from: 'Moss Prowler', to: 'Moss Devourer' },
    ]);
    const after = getObject(done.state, oid);
    expect(after.incarnation).toBe(before.incarnation);
    expect(after.battlefieldTimestamp).toBeGreaterThan(before.battlefieldTimestamp!);
    expect(after.damage).toBe(1);
    expect(after.summoningSick).toBe(true);
    const face = characteristicsOf(done.state, oid);
    expect([face.name, face.power, face.toughness, face.colors]).toEqual(['Moss Devourer', 4, 4, []]);
    expect(face.keywords).toContain('flying');
    // The back face prints no transform ability, so nothing turns it back.
    expect(activations(done.state)).toEqual([]);
  });

  it.each(['nonmana', 'mana'] as const)(
    'tracks a back-face %s ability separately without forgetting either face',
    (kind) => {
      const pump = (bonus: number) => ({
        kind: 'activated',
        cost: { mana: { G: 1 } },
        activateOnlyOnceEachTurn: true,
        effects: [
          { kind: 'pumpUntilEndOfTurn', power: bonus, toughness: bonus, target: { kind: 'selfCreature' } },
        ],
      });
      const transform = {
        kind: 'activated',
        cost: { mana: { generic: 1 } },
        transformSelf: true,
        effects: [],
      };
      const backAbility =
        kind === 'nonmana'
          ? pump(4)
          : {
              kind: 'activated',
              cost: { mana: {}, tapSelf: true },
              activateOnlyOnceEachTurn: true,
              effects: [{ kind: 'addMana', produces: ['G'], amount: 1 }],
            };
      const card = parseCard({
        ...PROWLER,
        abilities: [pump(2), transform],
        backFace: {
          kind: 'creature',
          name: 'Moss Devourer',
          colors: [],
          subtypes: ['Werewolf'],
          power: 4,
          toughness: 4,
          abilities: [backAbility, transform],
        },
      });
      const start = scenario({ battlefield: [{ card, controller: 0 }, ...FORESTS, ...FORESTS] });
      const oid = oidOf(start.state, card.name);
      const options = (state: GameState) =>
        legalActions(state).flatMap((action) => {
          if (
            (action.type === 'activateAbility' || action.type === 'activateManaAbility') &&
            action.oid === oid
          ) {
            return [{ index: action.abilityIndex ?? 0, action }];
          }
          return [];
        });
      const indexes = (state: GameState) =>
        options(state)
          .map(({ index }) => index)
          .sort();
      const activate = (current: ReduceResult, index: number) => {
        const choice = options(current.state).find((option) => option.index === index);
        if (choice === undefined) throw new Error(`activation ${index} not offered`);
        const result = resolveAll(apply(current, choice.action));
        return choice.action.type === 'activateManaAbility'
          ? untapObject(beginTrace(result.state), oid)
          : result;
      };

      const pumpedFront = activate(start, 0);
      expect(indexes(pumpedFront.state)).toEqual([1]);
      const back = activate(pumpedFront, 1);
      expect(characteristicsOf(back.state, oid).name).toBe('Moss Devourer');
      expect(indexes(back.state)).toEqual([0, 1]);
      const pumpedBack = activate(back, 0);
      expect(indexes(pumpedBack.state)).toEqual([1]);
      const front = activate(pumpedBack, 1);
      expect(characteristicsOf(front.state, oid).name).toBe(card.name);
      expect(indexes(front.state)).toEqual([1]);
      expect(indexes(activate(front, 1).state)).toEqual([1]);
    },
  );

  it('ignores a second instruction already on the stack when it transformed (CR 701.28f)', () => {
    const start = scenario({ battlefield: [{ card: PROWLER, controller: 0 }, ...FORESTS] });
    const first = apply({ state: start.state, events: [] }, activations(start.state)[0]!);
    const [again] = activations(first.state);
    if (again === undefined) throw new Error('a second activation was not offered with priority held');
    const done = resolveAll(apply(first, again));
    expect(eventsOfType(done.events, 'permanentTransformed')).toHaveLength(1);
    expect(characteristicsOf(done.state, oidOf(done.state, 'Moss Prowler')).name).toBe('Moss Devourer');
  });

  it('returns to its front face when it leaves the battlefield (CR 712.14)', () => {
    const start = scenario({ battlefield: [{ card: PROWLER, controller: 0 }, ...FORESTS] });
    const done = resolveAll(apply({ state: start.state, events: [] }, activations(start.state)[0]!));
    const oid = oidOf(done.state, 'Moss Prowler');
    const bounced = moveObject(beginTrace(done.state), oid, 'hand');
    expect(getObject(bounced.state, oid).faceCard).toBeUndefined();
    expect(characteristicsOf(bounced.state, oid).name).toBe('Moss Prowler');
  });

  it('triggers each werewolf face only on its own reading of the previous turn', () => {
    const base = scenario({ battlefield: [{ card: TANNER, controller: 0 }] }).state;
    expect(upkeepTriggers(withPreviousTurn(base, undefined))).toEqual([]);
    expect(upkeepTriggers(withPreviousTurn(base, 'twoOrMoreByOnePlayer'))).toEqual([]);
    const night = withPreviousTurn(base, 'none');
    const stacked = putTriggersOnStack(beginTrace(night), upkeepTriggers(night));
    const turned = resolveTop(stacked);
    const oid = oidOf(turned.state, 'Hamlet Tanner');
    expect(characteristicsOf(turned.state, oid).power).toBe(4);
    expect(upkeepTriggers(withPreviousTurn(turned.state, 'none'))).toEqual([]);
    const day = withPreviousTurn(turned.state, 'twoOrMoreByOnePlayer');
    const back = resolveTop(putTriggersOnStack(beginTrace(day), upkeepTriggers(day)));
    expect(characteristicsOf(back.state, oid).name).toBe('Hamlet Tanner');
  });

  it('rechecks the werewolf condition as the trigger resolves (CR 603.4)', () => {
    const base = scenario({ battlefield: [{ card: TANNER, controller: 0 }] }).state;
    const night = withPreviousTurn(base, 'none');
    const stacked = putTriggersOnStack(beginTrace(night), upkeepTriggers(night));
    const changed = { ...stacked, state: withPreviousTurn(stacked.state, undefined) };
    const done = resolveTop(changed);
    expect(eventsOfType(done.events, 'permanentTransformed')).toEqual([]);
  });

  it('records the previous turn from the casts actually made', () => {
    const SHOCK = instant('Test Spark', [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }], {
      G: 1,
    });
    const cast = (hand: readonly Card[], lands: number): GameState => {
      let current: ReduceResult = {
        state: scenario({
          battlefield: Array.from({ length: lands }, () => ({ card: FOREST, controller: 0 as PlayerId })),
          hands: [hand, []],
        }).state,
        events: [],
      };
      for (let guard = 0; guard < 400; guard += 1) {
        if (current.state.turn.number > 1 && current.state.turn.step === 'upkeep') return current.state;
        const options = legalActions(current.state);
        const spell = options.find((option) => option.type === 'castSpell');
        const next = spell ?? options.find((option) => option.type === 'passPriority') ?? options[0];
        if (next === undefined) throw new Error('no legal action');
        current = apply(current, next);
      }
      throw new Error('did not reach the next upkeep');
    };
    expect(cast([], 0).turn.previousTurnSpells).toBe('none');
    expect(cast([SHOCK], 1).turn.previousTurnSpells).toBeUndefined();
    expect(cast([SHOCK, SHOCK], 2).turn.previousTurnSpells).toBe('twoOrMoreByOnePlayer');
  });
});
