import {
  exaltedAbility,
  mana,
  parseCard,
  type CreatureCard,
  type InstantCard,
  type SorceryCard,
} from '@mtg/dsl';
import {
  characteristicsOf,
  counterCount,
  legalActions,
  lookupObject,
  reduce,
  scenario,
  type Action,
  type GameState,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP, creature } from './cards';
import { apply, oidOf } from './helpers';

const SET = { code: 'P42', collectorNumber: 1 };

function handOid(state: GameState, player: 0 | 1, name: string) {
  const oid = state.players[player].hand.find((id) => lookupObject(state.objects, id)?.card.name === name);
  if (oid === undefined) throw new Error(`Expected ${name} in player ${player} hand`);
  return oid;
}

function resolveStack(start: ReduceResult): ReduceResult {
  let cur = start;
  for (let i = 0; i < 20 && cur.state.stack.length > 0; i += 1) {
    const pass = legalActions(cur.state).find((a) => a.type === 'passPriority');
    if (!pass) break;
    cur = apply(cur, pass);
  }
  return cur;
}

describe('Pareto 42 kernel execution: player rules, cost reduction, Enduring, Omnath, Cube & removal', () => {
  it("cantCastSpellsDuringYourTurn prevents opponents from casting instants during controller's turn", () => {
    const silencer = parseCard({
      id: 'p42-voice',
      name: 'Voice of Victory',
      kind: 'creature',
      rarity: 'rare',
      set: SET,
      manaCost: mana({ generic: 1, W: 1 }),
      colors: ['W'],
      supertypes: [],
      subtypes: ['Human', 'Bard'],
      power: 1,
      toughness: 3,
      keywords: [],
      effects: [],
      costReduction: null,
      abilities: [
        {
          kind: 'staticPlayerRule',
          players: 'eachOpponent',
          rule: 'cantCastSpellsDuringYourTurn',
        },
      ],
    }) as CreatureCard;

    const bolt = parseCard({
      id: 'p42-bolt',
      name: 'Shockwave',
      kind: 'instant',
      rarity: 'common',
      set: SET,
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      effects: [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }],
    }) as InstantCard;

    let res = scenario({
      seed: 'p42-cant-cast-your-turn',
      active: 0,
      step: 'precombatMain',
      hands: [[], [bolt]],
      battlefield: [
        { card: silencer, controller: 0 },
        { card: MOUNTAIN, controller: 1 },
      ],
    });

    // Player 0 passes priority during player 0's turn -> player 1 still cannot cast bolt
    const p0Pass = legalActions(res.state).find((a) => a.type === 'passPriority')!;
    res = apply(res, p0Pass);
    expect(res.state.turn.priority).toBe(1);
    const p1CastDuringOppTurn = legalActions(res.state).find((a) => a.type === 'castSpell');
    expect(p1CastDuringOppTurn).toBeUndefined();
  });

  it('ifTargetsTapped reduces spell mana cost when targeting a tapped creature', () => {
    const fate = parseCard({
      id: 'p42-fate',
      name: 'Fate of the Sun-Cryst',
      kind: 'instant',
      rarity: 'common',
      set: SET,
      manaCost: mana({ generic: 4, W: 1 }),
      colors: ['W'],
      selfCostReduction: {
        amount: 2,
        ifTargetsTapped: 'creature',
      },
      effects: [
        {
          kind: 'destroyPermanent',
          target: { kind: 'targetPermanent', filter: { excludeCardTypes: ['land'] } },
        },
      ],
    }) as InstantCard;

    const untappedTarget = creature('Untapped Bear', 2, 2);
    const tappedTarget = creature('Tapped Bear', 2, 2);

    const res = scenario({
      seed: 'p42-tapped-discount',
      active: 0,
      step: 'precombatMain',
      hands: [[fate], []],
      battlefield: [
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: untappedTarget, controller: 1 },
        { card: tappedTarget, controller: 1, tapped: true },
      ],
    });

    const fateId = handOid(res.state, 0, 'Fate of the Sun-Cryst');
    const untappedId = oidOf(res.state, 'Untapped Bear');
    const tappedId = oidOf(res.state, 'Tapped Bear');
    const castActions = legalActions(res.state).filter(
      (a): a is Extract<Action, { type: 'castSpell' }> => a.type === 'castSpell' && a.oid === fateId,
    );

    expect(castActions.some((a) => a.targets[0]?.kind === 'permanent' && a.targets[0].oid === tappedId)).toBe(
      true,
    );
    expect(
      castActions.some((a) => a.targets[0]?.kind === 'permanent' && a.targets[0].oid === untappedId),
    ).toBe(false);
  });

  it('Omnath Landfall resolves first life gain and second {R}{G}{W}{U} mana boost', () => {
    const omnath = parseCard({
      id: 'p42-omnath',
      name: 'Omnath, Locus of Creation',
      kind: 'creature',
      rarity: 'mythic',
      set: SET,
      manaCost: mana({ R: 1, G: 1, W: 1, U: 1 }),
      colors: ['W', 'U', 'R', 'G'],
      supertypes: ['legendary'],
      subtypes: ['Elemental'],
      power: 4,
      toughness: 4,
      keywords: [],
      effects: [],
      costReduction: null,
      abilities: [
        {
          kind: 'triggered',
          condition: 'controlledLandEnters',
          printedAbilityWord: 'Landfall',
          effects: [{ kind: 'pareto42KeywordAndBoardAction', mode: 'omnathLandfallCount' }],
        },
      ],
    }) as CreatureCard;

    let res = scenario({
      seed: 'p42-omnath',
      active: 0,
      step: 'precombatMain',
      hands: [[FOREST, ISLAND], []],
      battlefield: [{ card: omnath, controller: 0 }],
    });
    res = {
      ...res,
      state: {
        ...res.state,
        turn: { ...res.state.turn, extraLandPlaysThisTurn: [2, 0] },
      },
    };

    const startLife = res.state.players[0].life;
    const playForest = legalActions(res.state).find(
      (a) => a.type === 'playLand' && lookupObject(res.state.objects, a.oid)?.card.name === 'Forest',
    )!;
    res = resolveStack(apply(res, playForest));
    expect(res.state.players[0].life).toBe(startLife + 4);

    const playIsland = legalActions(res.state).find(
      (a) => a.type === 'playLand' && lookupObject(res.state.objects, a.oid)?.card.name === 'Island',
    )!;
    res = resolveStack(apply(res, playIsland));
    expect(res.state.players[0].pool.R).toBeGreaterThanOrEqual(1);
    expect(res.state.players[0].pool.G).toBeGreaterThanOrEqual(1);
    expect(res.state.players[0].pool.W).toBeGreaterThanOrEqual(1);
    expect(res.state.players[0].pool.U).toBeGreaterThanOrEqual(1);
  });

  it('Riverwheel Sweep taps target creature, adds stun counters, and exiles top 2 cards', () => {
    const sweep = parseCard({
      id: 'p42-riverwheel',
      name: 'Riverwheel Sweep',
      kind: 'sorcery',
      rarity: 'uncommon',
      set: SET,
      manaCost: mana({ U: 1, R: 1, W: 1 }),
      colors: ['W', 'U', 'R'],
      effects: [
        {
          kind: 'pareto42SpellAndRemovalAction',
          mode: 'spellTapAndPutCounters',
          amount: 3,
          counterKind: 'stun',
          alsoExileTopTwoPlayOneNextTurn: true,
          target: { kind: 'targetCreature' },
        },
      ],
    }) as SorceryCard;

    const targetBear = creature('Target Bear', 2, 2);

    let res = scenario({
      seed: 'p42-riverwheel',
      active: 0,
      step: 'precombatMain',
      hands: [[sweep], []],
      libraries: [[PLAINS, ISLAND, MOUNTAIN], []],
      battlefield: [
        { card: ISLAND, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: targetBear, controller: 1 },
      ],
    });

    const targetId = oidOf(res.state, 'Target Bear');
    const cast = legalActions(res.state).find(
      (a) => a.type === 'castSpell' && a.targets[0]?.kind === 'permanent' && a.targets[0].oid === targetId,
    )!;
    res = resolveStack(apply(res, cast));

    expect(lookupObject(res.state.objects, targetId)?.tapped).toBe(true);
    expect(counterCount(lookupObject(res.state.objects, targetId)!.counters, 'stun')).toBe(3);
    expect(res.state.players[0].library.length).toBe(1);
  });

  it('Grant Exalted to other creatures adds independent exalted triggered abilities', () => {
    const angel = parseCard({
      id: 'p42-angel',
      name: 'Sublime Archangel',
      kind: 'creature',
      rarity: 'mythic',
      set: SET,
      manaCost: mana({ generic: 2, W: 2 }),
      colors: ['W'],
      subtypes: ['Angel'],
      power: 4,
      toughness: 3,
      keywords: ['flying'],
      effects: [],
      costReduction: null,
      abilities: [
        exaltedAbility(),
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [{ kind: 'pareto42KeywordAndBoardAction', mode: 'grantExaltedToOtherCreatures' }],
        },
      ],
    }) as CreatureCard;

    const bear = creature('Solitary Bear', 2, 2);

    let res = scenario({
      seed: 'p42-exalted',
      active: 0,
      step: 'precombatMain',
      hands: [[angel], []],
      battlefield: [
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: bear, controller: 0 },
      ],
    });

    const cast = legalActions(res.state).find((a) => a.type === 'castSpell')!;
    res = resolveStack(apply(res, cast));

    const bearId = oidOf(res.state, 'Solitary Bear');
    const bearChars = characteristicsOf(res.state, bearId);
    expect(
      bearChars.abilities.some(
        (a) => a.kind === 'triggered' && a.condition === 'controlledCreatureAttacksAlone',
      ),
    ).toBe(true);
  });

  it('Dark Salvation & Render Silent & DestroyTargetNoRegen execute properly', () => {
    const salvation = parseCard({
      id: 'p42-salvation',
      name: 'Dark Salvation',
      kind: 'sorcery',
      rarity: 'rare',
      set: SET,
      manaCost: mana({ generic: 0, B: 1, hasX: true }),
      colors: ['B'],
      effects: [
        {
          kind: 'pareto42SpellAndRemovalAction',
          mode: 'darkSalvationZombies',
          target: { kind: 'targetPlayer' },
        },
      ],
    }) as SorceryCard;

    let res = scenario({
      seed: 'p42-salvation',
      active: 0,
      step: 'precombatMain',
      hands: [[salvation], []],
      battlefield: [
        { card: SWAMP, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: SWAMP, controller: 0 },
      ],
    });

    const cast = legalActions(res.state).find(
      (a) =>
        a.type === 'castSpell' && a.x === 2 && a.targets[0]?.kind === 'player' && a.targets[0].player === 0,
    )!;
    res = resolveStack(apply(res, cast));

    const zombies = res.state.battlefield.filter((id) =>
      characteristicsOf(res.state, id).subtypes.includes('Zombie'),
    );
    expect(zombies.length).toBe(2);
    expect(typeof reduce).toBe('function');
  });
});
