import { parseCard, ZERO_MANA_COST, type Card } from '@mtg/dsl';
import {
  applyDamage,
  beginTrace,
  characteristicsOf,
  counterCount,
  createGame,
  getObject,
  legalActions,
  moveObject,
  objectId,
  powerOf,
  reduce,
  toughnessOf,
  withObjects,
  type GameState,
  type ObjectId,
  type PlayerId,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { activateNinjutsu } from '../src/ninjutsu';
import { pareto22aBattleboxExecution, pareto22aBattleboxStepHooks } from '../src/families/pareto22a-battlebox';

const SET = { code: 'P22', collectorNumber: 1 } as const;

function makeCreature(
  id: string,
  name: string,
  power: number,
  toughness: number,
  extra: Record<string, unknown> = {},
): Card {
  return parseCard({
    id,
    name,
    kind: 'creature',
    manaCost: { ...ZERO_MANA_COST, generic: 2 },
    colors: [],
    rarity: 'uncommon',
    set: SET,
    subtypes: ['Beast'],
    power,
    toughness,
    ...extra,
  });
}

function makeLand(
  id: string,
  name: string,
  basicLandType: 'Plains' | 'Island' | 'Swamp' | 'Mountain' | 'Forest',
): Card {
  const color = { Plains: 'W', Island: 'U', Swamp: 'B', Mountain: 'R', Forest: 'G' }[basicLandType];
  return parseCard({
    id,
    name,
    kind: 'land',
    rarity: 'common',
    set: SET,
    supertypes: ['basic'],
    basicLandType,
    subtypes: [],
    producesMana: [color],
  });
}

function baseState(p0Cards: Card[] = [], p1Cards: Card[] = []): GameState {
  const filler = makeLand('filler', 'Forest', 'Forest');
  const deck0 = [...p0Cards, ...Array.from({ length: Math.max(10, 15 - p0Cards.length) }, () => filler)];
  const deck1 = [...p1Cards, ...Array.from({ length: Math.max(10, 15 - p1Cards.length) }, () => filler)];
  let state = createGame({
    decks: [
      { name: 'P0', cards: deck0 },
      { name: 'P1', cards: deck1 },
    ],
    seed: '42',
  }).state;
  for (let i = 0; i < 6; i += 1) {
    const keep0 = legalActions(state, 0).find((a) => a.type === 'keepHand');
    if (keep0) {
      state = reduce(state, keep0).state;
      continue;
    }
    const keep1 = legalActions(state, 1).find((a) => a.type === 'keepHand');
    if (keep1) {
      state = reduce(state, keep1).state;
      continue;
    }
    break;
  }
  return state;
}

function putOnBattlefield(
  state: GameState,
  card: Card,
  controller: PlayerId,
  extra: Record<string, unknown> = {},
): {
  state: GameState;
  oid: ObjectId;
} {
  const oid = objectId(state.nextId);
  const obj = {
    oid,
    card,
    owner: controller,
    controller,
    zone: 'library' as const,
    tapped: false,
    damage: 0,
    deathtouched: false,
    counters: { plusOnePlusOne: 0, minusOneMinusOne: 0 },
    summoningSick: false,
    token: false,
    ...extra,
  };
  const added: GameState = {
    ...state,
    nextId: state.nextId + 1,
    objects: withObjects(state.objects, { [oid]: obj }),
    players:
      controller === 0
        ? [{ ...state.players[0], library: [...state.players[0].library, oid] }, state.players[1]]
        : [state.players[0], { ...state.players[1], library: [...state.players[1].library, oid] }],
  };
  const moved = moveObject(beginTrace(added), oid, 'battlefield', { controller });
  return { state: moved.state, oid };
}

function putInHand(state: GameState, card: Card, owner: PlayerId): { state: GameState; oid: ObjectId } {
  const oid = objectId(state.nextId);
  const obj = {
    oid,
    card,
    owner,
    controller: owner,
    zone: 'hand' as const,
    tapped: false,
    damage: 0,
    deathtouched: false,
    counters: { plusOnePlusOne: 0, minusOneMinusOne: 0 },
    summoningSick: false,
    token: false,
  };
  const next: GameState = {
    ...state,
    nextId: state.nextId + 1,
    objects: withObjects(state.objects, { [oid]: obj }),
    players:
      owner === 0
        ? [{ ...state.players[0], hand: [...state.players[0].hand, oid] }, state.players[1]]
        : [state.players[0], { ...state.players[1], hand: [...state.players[1].hand, oid] }],
  };
  return { state: next, oid };
}

function mockApplyCtx(
  state: GameState,
  controller: PlayerId,
  sourceOid: ObjectId,
  target: { readonly kind: 'permanent'; readonly oid: ObjectId } | null = null,
) {
  return {
    trace: beginTrace(state),
    controller,
    sourceOid,
    target,
    number: (a: number) => a,
    x: null,
  } as Parameters<typeof pareto22aBattleboxExecution.drawCardsAtNextUpkeep.apply>[1];
}

describe('pareto 22a kernel — Battle Box mechanics and family effects', () => {
  it('Wither (CR 702.80) deals damage to creatures as -1/-1 counters and to players as normal life loss', () => {
    const ramGang = makeCreature('ram-gang', 'Boggart Ram-Gang', 3, 3, {
      keywords: ['haste'],
      keywordAbilities: [{ kind: 'wither' }],
    });
    const bear = makeCreature('bear', 'Grizzly Bears', 4, 4);
    let state = baseState();
    const a = putOnBattlefield(state, ramGang, 0);
    const b = putOnBattlefield(a.state, bear, 1);
    state = b.state;

    // Damage to creature -> -1/-1 counters, 0 marked damage.
    const toCreature = applyDamage(beginTrace(state), [
      {
        sourceOid: a.oid,
        controller: 0,
        recipient: { kind: 'permanent', oid: b.oid },
        amount: 3,
        deathtouch: false,
        lifelink: false,
        combat: true,
        preventable: true,
      },
    ]);
    expect(counterCount(getObject(toCreature.state, b.oid).counters, 'minusOneMinusOne')).toBe(3);
    expect(getObject(toCreature.state, b.oid).damage).toBe(0);
    expect(powerOf(toCreature.state, b.oid)).toBe(1);
    expect(toughnessOf(toCreature.state, b.oid)).toBe(1);

    // Damage to player -> normal life loss, 0 poison counters.
    const toPlayer = applyDamage(beginTrace(state), [
      {
        sourceOid: a.oid,
        controller: 0,
        recipient: { kind: 'player', player: 1 },
        amount: 3,
        deathtouch: false,
        lifelink: false,
        combat: true,
        preventable: true,
      },
    ]);
    expect(toPlayer.state.players[1].life).toBe(17);
    expect(toPlayer.state.players[1].poison ?? 0).toBe(0);
  });

  it('Vanishing N (CR 702.63) enters with N time counters', () => {
    const riftwatcher = makeCreature('riftwatcher', 'Aven Riftwatcher', 2, 3, {
      keywords: ['flying'],
      keywordAbilities: [{ kind: 'vanishing', count: 3 }],
    });
    const entered = putOnBattlefield(baseState(), riftwatcher, 0);
    expect(counterCount(getObject(entered.state, entered.oid).counters, 'time')).toBe(3);
  });

  it('Echo (CR 702.30) marks echoPending on entry', () => {
    const grunts = makeCreature('grunts', 'Simian Grunts', 3, 4, {
      keywordAbilities: [
        { kind: 'flash' },
        { kind: 'echo', cost: { ...ZERO_MANA_COST, generic: 2, G: 1 } },
      ],
    });
    const entered = putOnBattlefield(baseState(), grunts, 0);
    expect(getObject(entered.state, entered.oid).echoPending).toBe(true);
  });

  it('Ninjutsu (CR 702.49) bounces unblocked attacker and puts Ninja onto battlefield tapped and attacking', () => {
    const ninja = makeCreature('ninja', 'Ninja of the Deep Hours', 2, 2, {
      colors: ['U'],
      manaCost: { ...ZERO_MANA_COST, generic: 3, U: 1 },
      keywordAbilities: [{ kind: 'ninjutsu', cost: { ...ZERO_MANA_COST, generic: 1, U: 1 } }],
    });
    const scout = makeCreature('scout', 'Ornithopter', 0, 2);
    let state = baseState();
    const s = putOnBattlefield(state, scout, 0);
    const n = putInHand(s.state, ninja, 0);
    state = {
      ...n.state,
      turn: { ...n.state.turn, active: 0, step: 'declareBlockers', priority: 0 },
      combat: {
        attacks: [{ oid: s.oid, defender: 1 }],
        blocks: [],
        firstStrikeDamageDone: false,
        regularDamageDone: false,
      },
      players: [
        { ...n.state.players[0], pool: { W: 0, U: 2, B: 0, R: 0, G: 0, C: 0 } },
        n.state.players[1],
      ],
    };

    const actions = legalActions(state, 0);
    const ninjutsuAct = actions.find(
      (a) => a.type === 'activateNinjutsu' && a.oid === n.oid && a.returnAttacker === s.oid,
    );
    expect(ninjutsuAct).toBeDefined();

    const after = activateNinjutsu(beginTrace(state), {
      type: 'activateNinjutsu',
      player: 0,
      oid: n.oid,
      returnAttacker: s.oid,
    }).state;
    expect(getObject(after, s.oid).zone).toBe('hand');
    expect(getObject(after, n.oid).zone).toBe('battlefield');
    expect(getObject(after, n.oid).tapped).toBe(true);
    expect(after.combat.attacks).toEqual([{ oid: n.oid, defender: 1 }]);
  });

  it('Loxodon Gatekeeper static rule forces opponents artifacts, creatures, and lands to enter tapped', () => {
    const gatekeeper = makeCreature('gatekeeper', 'Loxodon Gatekeeper', 2, 3, {
      abilities: [
        {
          kind: 'staticPlayerRule',
          players: 'eachOpponent',
          rule: 'artifactsCreaturesAndLandsOpponentsControlEnterTapped',
        },
      ],
    });
    const oppCreature = makeCreature('opp-c', 'Bear', 2, 2);
    const ownCreature = makeCreature('own-c', 'Bear', 2, 2);
    const oppLand = makeLand('opp-l', 'Plains', 'Plains');
    let state = baseState();
    state = putOnBattlefield(state, gatekeeper, 0).state;
    const oc = putOnBattlefield(state, oppCreature, 1);
    const ol = putOnBattlefield(oc.state, oppLand, 1);
    const yc = putOnBattlefield(ol.state, ownCreature, 0);

    expect(getObject(yc.state, oc.oid).tapped).toBe(true);
    expect(getObject(yc.state, ol.oid).tapped).toBe(true);
    expect(getObject(yc.state, yc.oid).tapped).toBe(false);
  });

  it('Domain pump scales by distinct basic land types controlled', () => {
    let state = baseState();
    state = putOnBattlefield(state, makeLand('p', 'Plains', 'Plains'), 0).state;
    state = putOnBattlefield(state, makeLand('i', 'Island', 'Island'), 0).state;
    state = putOnBattlefield(state, makeLand('i2', 'Island', 'Island'), 0).state;
    state = putOnBattlefield(state, makeLand('s', 'Swamp', 'Swamp'), 0).state;
    const target = putOnBattlefield(state, makeCreature('t', 'Hill Giant', 5, 5), 1);
    state = target.state;

    const after = pareto22aBattleboxExecution.pumpPerBasicLandTypeControlled.apply(
      {
        kind: 'pumpPerBasicLandTypeControlled',
        powerPer: -1,
        toughnessPer: -1,
        target: { kind: 'targetCreature' },
        domainWord: true,
      },
      mockApplyCtx(state, 0, target.oid, { kind: 'permanent', oid: target.oid }),
    ).state;
    // 3 distinct basic land types (Plains, Island, Swamp) -> -3/-3
    expect(powerOf(after, target.oid)).toBe(2);
    expect(toughnessOf(after, target.oid)).toBe(2);
  });

  it('Slowtrip schedules a delayed draw that resolves on upkeep step entry', () => {
    const state = baseState();
    const startHand = state.players[0].hand.length;
    const queued = pareto22aBattleboxExecution.drawCardsAtNextUpkeep.apply(
      { kind: 'drawCardsAtNextUpkeep', count: 1 },
      mockApplyCtx(state, 0, objectId(999)),
    );
    expect(queued.state.delayedUpkeepDraws).toEqual([{ player: 0, count: 1 }]);
    const afterUpkeep = pareto22aBattleboxStepHooks.upkeep[0]!(queued).state;
    expect(afterUpkeep.players[0].hand.length).toBe(startHand + 1);
    expect(afterUpkeep.delayedUpkeepDraws).toEqual([]);
  });

  it('Tree of Redemption exchanges controller life total with creature toughness', () => {
    const tree = makeCreature('tree', 'Tree of Redemption', 0, 13, {
      keywordAbilities: [{ kind: 'defender' }],
    });
    const placed = putOnBattlefield(baseState(), tree, 0);
    const after = pareto22aBattleboxExecution.exchangeLifeTotalWithSourceToughness.apply(
      { kind: 'exchangeLifeTotalWithSourceToughness' },
      mockApplyCtx(placed.state, 0, placed.oid),
    ).state;
    expect(after.players[0].life).toBe(13);
    expect(toughnessOf(after, placed.oid)).toBe(20);
  });

  it('Wild Mongrel pumps itself and changes color until end of turn', () => {
    const mongrel = makeCreature('mongrel', 'Wild Mongrel', 2, 2, {
      manaCost: { ...ZERO_MANA_COST, generic: 1, G: 1 },
      colors: ['G'],
    });
    const placed = putOnBattlefield(baseState(), mongrel, 0);
    const after = pareto22aBattleboxExecution.pumpSelfAndBecomeChosenColorUntilEndOfTurn.apply(
      { kind: 'pumpSelfAndBecomeChosenColorUntilEndOfTurn', power: 1, toughness: 1 },
      mockApplyCtx(placed.state, 0, placed.oid),
    ).state;
    expect(powerOf(after, placed.oid)).toBe(3);
    expect(toughnessOf(after, placed.oid)).toBe(3);
    expect(characteristicsOf(after, placed.oid).colors).toEqual(['B']);
  });

  it('Wall of Roots -0/-1 counter reduces toughness via Layer 7d', () => {
    const wall = makeCreature('wall', 'Wall of Roots', 0, 5, {
      manaCost: { ...ZERO_MANA_COST, generic: 1, G: 1 },
      colors: ['G'],
      keywordAbilities: [{ kind: 'defender' }],
      abilities: [
        {
          kind: 'activated',
          cost: {
            mana: ZERO_MANA_COST,
            tapSelf: false,
            sacrificeSelf: false,
            putCounterOnSelf: { counter: 'minusZeroMinusOne', count: 1 },
          },
          activateOnlyOnceEachTurn: true,
          effects: [{ kind: 'addMana', produces: ['G'], amount: 1 }],
        },
      ],
    });
    const placed = putOnBattlefield(baseState(), wall, 0);
    const ready: GameState = {
      ...placed.state,
      turn: { ...placed.state.turn, active: 0, step: 'precombatMain', priority: 0 },
    };
    const act = legalActions(ready, 0).find(
      (a) => a.type === 'activateManaAbility' && a.oid === placed.oid && a.color === 'G',
    );
    expect(act).toBeDefined();
    const after = reduce(ready, act!).state;
    expect(counterCount(getObject(after, placed.oid).counters, 'minusZeroMinusOne')).toBe(1);
    expect(toughnessOf(after, placed.oid)).toBe(4);
    expect(powerOf(after, placed.oid)).toBe(0);
    expect(after.players[0].pool.G).toBe(1);
    // Activate only once each turn: cannot activate a second time this turn.
    const secondAct = legalActions(after, 0).find(
      (a) => a.type === 'activateManaAbility' && a.oid === placed.oid && a.color === 'G',
    );
    expect(secondAct).toBeUndefined();
  });
});
