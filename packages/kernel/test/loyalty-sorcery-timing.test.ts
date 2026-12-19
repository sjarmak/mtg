import { parseCard } from '@mtg/dsl';
import {
  beginTrace,
  controllerOf,
  legalActions,
  lookupObject,
  moveObject,
  onlyObject,
  scenario,
  validateAction,
  type GameState,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { abilities, controlledBy, withContinuous } from './continuous-helpers';
import { creature, instant, ISLAND, sorcery } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

const WALKER = parseCard({
  kind: 'planeswalker',
  id: 'loyalty-timing-walker',
  name: 'Timing Walker',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 991 },
  manaCost: {},
  startingLoyalty: 4,
  abilities: [
    { kind: 'staticPlayerRule', players: 'eachOpponent', rule: 'castSpellsOnlyAsSorcery' },
    {
      kind: 'activated',
      cost: { mana: {} },
      loyaltyCost: 1,
      effects: [{ kind: 'castSorceriesAsThoughFlashUntilYourNextTurn' }],
    },
  ],
});
const GAIN = [{ kind: 'gainLife' as const, amount: 2, target: { kind: 'noTarget' as const } }];
const INSTANT = instant('Timing Instant', GAIN, {});
const SORCERY = sorcery('Timing Sorcery', GAIN, {});
const FLASH = creature('Timing Flash Creature', 1, 1, { cost: {}, keywordAbilities: [{ kind: 'flash' }] });
const BODY = creature('Timing Ordinary Creature', 1, 1, { cost: {} });
const SPELLS = [INSTANT, SORCERY, FLASH, BODY];
const FREE_CAST = parseCard({
  kind: 'sorcery',
  id: 'timing-free-cast',
  name: 'Timing Free Cast',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 992 },
  manaCost: { hasX: true },
  effects: [
    { kind: 'castCopiesOfCardsExiledThisResolutionWithoutPayingManaCosts', topXOriginalsProfile: true },
  ],
});

function castNames(state: GameState): readonly string[] {
  return legalActions(state)
    .flatMap((action) =>
      action.type === 'castSpell' ? [lookupObject(state.objects, action.oid)!.card.name] : [],
    )
    .sort();
}

function activate(current: ReduceResult): ReduceResult {
  const action = legalActions(current.state).find((candidate) => candidate.type === 'activateAbility');
  if (!action) throw new Error('missing timing activation');
  let next = apply(current, action);
  next = apply(next, { type: 'passPriority', player: action.player });
  return apply(next, { type: 'passPriority', player: action.player === 0 ? 1 : 0 });
}

function nextMain(current: ReduceResult): ReduceResult {
  const number = current.state.turn.number;
  for (let guard = 0; guard < 100; guard += 1) {
    if (current.state.turn.number > number && current.state.turn.step === 'precombatMain') return current;
    const action = legalActions(current.state).find(
      (candidate) =>
        candidate.type === 'passPriority' ||
        (candidate.type === 'declareAttackers' && candidate.attackers.length === 0),
    );
    if (!action) throw new Error('cannot reach next main phase');
    current = apply(current, action);
  }
  throw new Error('next main phase budget exceeded');
}

describe('loyalty spell timing', () => {
  it('restricts the opponent, including flash, but not its controller or an empty-stack main phase', () => {
    const start = scenario({
      active: 1,
      battlefield: [{ card: WALKER, controller: 0 }],
      hands: [SPELLS, SPELLS],
    });
    expect(castNames(start.state)).toEqual(SPELLS.map((card) => card.name).sort());
    const cast = apply(start, {
      type: 'castSpell',
      player: 1,
      oid: handOidOf(start.state, 1, SORCERY.name),
      targets: [null],
    });
    expect(castNames(cast.state)).toEqual([]);
    expect(
      validateAction(cast.state, {
        type: 'castSpell',
        player: 1,
        oid: handOidOf(cast.state, 1, INSTANT.name),
        targets: [null],
      }),
    ).not.toBeNull();
    const controller = apply(cast, { type: 'passPriority', player: 1 });
    expect(castNames(controller.state)).toEqual([FLASH.name, INSTANT.name].sort());
  });

  it('uses live source control and abilities for the restriction', () => {
    const start = scenario({ battlefield: [{ card: WALKER, controller: 0 }], hands: [SPELLS, SPELLS] });
    const passed = apply(start, { type: 'passPriority', player: 0 });
    const oid = oidOf(start.state, WALKER.name);
    expect(castNames(passed.state)).toEqual([]);
    const stolen = withContinuous(passed.state, [controlledBy(onlyObject(oid), 1)]);
    expect(castNames(stolen)).toEqual([FLASH.name, INSTANT.name].sort());
    const stripped = withContinuous(passed.state, [abilities(onlyObject(oid), { removeAll: true })]);
    expect(castNames(stripped)).toEqual([FLASH.name, INSTANT.name].sort());
    const departed = moveObject(beginTrace(passed.state), oid, 'graveyard');
    expect(castNames(departed.state)).toEqual([FLASH.name, INSTANT.name].sort());
  });

  it('keeps resolved sorcery-only permission after departure and expires on the beneficiary next turn', () => {
    let current = activate(
      scenario({ battlefield: [{ card: WALKER, controller: 0 }], hands: [SPELLS, SPELLS] }),
    );
    expect(current.state.sorceryFlashUntilNextTurn).toEqual([0]);
    current = moveObject(beginTrace(current.state), oidOf(current.state, WALKER.name), 'graveyard');
    current = nextMain(current);
    expect(current.state.turn.active).toBe(1);
    current = apply(current, { type: 'passPriority', player: 1 });
    expect(castNames(current.state)).toEqual([FLASH.name, INSTANT.name, SORCERY.name].sort());
    expect(
      validateAction(current.state, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(current.state, 0, SORCERY.name),
        targets: [null],
      }),
    ).toBeNull();
    current = nextMain(current);
    expect(current.state.turn.active).toBe(0);
    expect(current.state.sorceryFlashUntilNextTurn).toBeUndefined();
    const response = apply(current, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(current.state, 0, INSTANT.name),
      targets: [null],
    });
    expect(castNames(response.state)).toEqual([FLASH.name]);
  });

  it('prevents casting during a resolving effect, even if that effect permits casting without mana', () => {
    for (const restricted of [false, true]) {
      const start = scenario({
        battlefield: [
          { card: ISLAND, controller: 0 },
          ...(restricted ? [{ card: WALKER, controller: 1 as const }] : []),
        ],
        hands: [[FREE_CAST], []],
        libraries: [[INSTANT], [SORCERY]],
      });
      const mana = legalActions(start.state).find((action) => action.type === 'activateManaAbility');
      if (!mana) throw new Error('missing mana activation');
      const funded = apply(start, mana);
      let current = apply(funded, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(start.state, 0, FREE_CAST.name),
        x: 1,
        targets: [null],
      });
      current = apply(current, { type: 'passPriority', player: 0 });
      current = apply(current, { type: 'passPriority', player: 1 });
      expect(castNames(current.state)).toEqual(restricted ? [] : [INSTANT.name]);
    }
  });

  it('expires on an inserted beneficiary turn, not the next ordinary opponent turn', () => {
    let current = activate(scenario({ battlefield: [{ card: WALKER, controller: 0 }], hands: [SPELLS, []] }));
    current = { ...current, state: { ...current.state, extraTurnSequence: { queue: [0], resume: 1 } } };
    current = nextMain(current);
    expect(current.state.turn.active).toBe(0);
    expect(current.state.sorceryFlashUntilNextTurn).toBeUndefined();
  });

  it('expires continuous effects and flash permissions together without restoring either and retains unrelated control', () => {
    let current = activate(
      scenario({
        battlefield: [
          { card: WALKER, controller: 0 },
          { card: BODY, controller: 0 },
          { card: BODY, controller: 0 },
        ],
      }),
    );
    current = nextMain(current);
    const bodies = current.state.battlefield.filter(
      (oid) => lookupObject(current.state.objects, oid)?.card.name === BODY.name,
    );
    const [expiring, permanent] = bodies;
    if (expiring === undefined || permanent === undefined) throw new Error('missing timing bodies');
    current = {
      ...current,
      state: withContinuous(current.state, [
        controlledBy(onlyObject(expiring), 1, { id: 'timing-expiring', duration: { untilNextTurnOf: 0 } }),
        controlledBy(onlyObject(permanent), 1, { id: 'timing-permanent' }),
      ]),
    };
    expect(current.state.sorceryFlashUntilNextTurn).toEqual([0]);
    expect(controllerOf(current.state, expiring)).toBe(1);
    expect(controllerOf(current.state, permanent)).toBe(1);
    current = nextMain(current);
    expect(current.state.turn.active).toBe(0);
    expect(current.state.sorceryFlashUntilNextTurn).toBeUndefined();
    expect(current.state.continuous.map((effect) => effect.id)).not.toContain('timing-expiring');
    expect(current.state.continuous.map((effect) => effect.id)).toContain('timing-permanent');
    expect(controllerOf(current.state, expiring)).toBe(0);
    expect(controllerOf(current.state, permanent)).toBe(1);
  });

  it('grants the resolving ability controller permission rather than the stolen source controller', () => {
    const start = scenario({ battlefield: [{ card: WALKER, controller: 0 }], hands: [SPELLS, SPELLS] });
    const ability = legalActions(start.state).find((action) => action.type === 'activateAbility');
    if (!ability) throw new Error('missing timing activation');
    let current = apply(start, ability);
    const oid = oidOf(current.state, WALKER.name);
    current = { ...current, state: withContinuous(current.state, [controlledBy(onlyObject(oid), 1)]) };
    current = apply(current, { type: 'passPriority', player: 0 });
    current = apply(current, { type: 'passPriority', player: 1 });
    expect(current.state.sorceryFlashUntilNextTurn).toEqual([0]);
    current = moveObject(beginTrace(current.state), oid, 'graveyard');
    current = nextMain(current);
    current = apply(current, { type: 'passPriority', player: 1 });
    expect(castNames(current.state)).toEqual([FLASH.name, INSTANT.name, SORCERY.name].sort());
  });

  it('deduplicates one beneficiary without erasing another beneficiary on turn expiry', () => {
    let current = activate(
      scenario({
        battlefield: [
          { card: WALKER, controller: 0 },
          { card: WALKER, controller: 0 },
          { card: WALKER, controller: 1 },
        ],
      }),
    );
    expect(current.state.sorceryFlashUntilNextTurn).toEqual([0]);
    current = activate(current);
    expect(current.state.sorceryFlashUntilNextTurn).toEqual([0]);
    current = activate(nextMain(current));
    expect(current.state.sorceryFlashUntilNextTurn).toEqual([0, 1]);
    current = nextMain(current);
    expect(current.state.sorceryFlashUntilNextTurn).toEqual([1]);
    current = nextMain(current);
    expect(current.state.sorceryFlashUntilNextTurn).toBeUndefined();
  });

  it('satisfies both-seat timing and prohibition precedence across phases and temporary permissions', () => {
    for (const active of [0, 1] as const)
      for (const controller of [0, 1] as const)
        for (const step of ['precombatMain', 'beginCombat', 'postcombatMain'] as const)
          for (const actor of [0, 1] as const)
            for (const permission of [false, true]) {
              let current = scenario({
                active,
                step,
                battlefield: [{ card: WALKER, controller }],
                hands: [SPELLS, SPELLS],
              });
              if (actor !== active) current = apply(current, { type: 'passPriority', player: active });
              const state = permission
                ? { ...current.state, sorceryFlashUntilNextTurn: [actor] }
                : current.state;
              const main = active === actor && step !== 'beginCombat';
              const expected = SPELLS.filter(
                (spell) =>
                  main ||
                  (controller === actor &&
                    (spell === FLASH || spell === INSTANT || (permission && spell === SORCERY))),
              )
                .map((spell) => spell.name)
                .sort();
              expect(castNames(state)).toEqual(expected);
              for (const spell of [INSTANT, SORCERY])
                expect(
                  validateAction(state, {
                    type: 'castSpell',
                    player: actor,
                    oid: handOidOf(state, actor, spell.name),
                    targets: [null],
                  }) === null,
                ).toBe(expected.includes(spell.name));
            }
  });
});
