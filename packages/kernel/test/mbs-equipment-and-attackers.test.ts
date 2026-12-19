import { describe, expect, it } from 'vitest';
import { parseCard } from '@mtg/dsl';
import {
  counterCount,
  hasKeyword,
  legalActions,
  lookupObject,
  pendingDecision,
  powerOf,
  scenario,
  toughnessOf,
  type GameState,
  type ObjectId,
  type ReduceResult,
} from '@mtg/kernel';
import { creature, FOREST, instant, lands, MOUNTAIN } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

const MORTARPOD = parseCard({
  kind: 'artifact',
  id: 'mbs-mortarpod',
  name: 'Mortarpod',
  rarity: 'uncommon',
  set: { code: 'MBS', collectorNumber: 1 },
  manaCost: { generic: 2 },
  subtypes: ['Equipment'],
  keywordAbilities: [{ kind: 'livingWeapon' }],
  printedKeywordReminders: ['livingWeapon'],
  abilities: [
    {
      kind: 'activated',
      cost: { mana: { generic: 2 }, tapSelf: false, sacrificeSelf: false },
      effects: [],
      attach: {
        modifications: [
          { kind: 'statBonus', power: 0, toughness: 1 },
          { kind: 'grantSacrificeDamageAbility', amount: 1 },
        ],
      },
    },
  ],
} as never);

const RALLY = parseCard({
  kind: 'instant',
  id: 'mbs-rally-the-forces',
  name: 'Rally the Forces',
  rarity: 'uncommon',
  set: { code: 'MBS', collectorNumber: 2 },
  manaCost: { generic: 2, R: 1 },
  colors: ['R'],
  effects: [
    {
      kind: 'pumpUntilEndOfTurn',
      power: 1,
      toughness: 0,
      target: { kind: 'noTarget' },
      scope: 'allPermanents',
      scopeFilter: { cardTypes: ['creature'], combat: 'attacking' },
    },
    {
      kind: 'grantKeywordUntilEndOfTurn',
      keyword: 'firstStrike',
      printedJoinedWithPump: true,
      target: { kind: 'noTarget' },
      scope: 'allPermanents',
      scopeFilter: { cardTypes: ['creature'], combat: 'attacking' },
    },
  ],
} as never);

const WELLSPRING_EFFECTS = [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }];
const ICHOR_WELLSPRING = parseCard({
  kind: 'artifact',
  id: 'mbs-ichor-wellspring',
  name: 'Ichor Wellspring',
  rarity: 'common',
  set: { code: 'MBS', collectorNumber: 3 },
  manaCost: { generic: 2 },
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfEnters',
      printedEntersOrPutIntoGraveyard: true,
      effects: WELLSPRING_EFFECTS,
    },
    { kind: 'triggered', condition: 'selfPutIntoGraveyardFromBattlefield', effects: WELLSPRING_EFFECTS },
  ],
} as never);

const VEDALKEN_INFUSER = parseCard({
  kind: 'creature',
  id: 'mbs-vedalken-infuser',
  name: 'Vedalken Infuser',
  rarity: 'uncommon',
  set: { code: 'MBS', collectorNumber: 4 },
  manaCost: { generic: 3, U: 1 },
  colors: ['U'],
  subtypes: ['Vedalken', 'Wizard'],
  power: 1,
  toughness: 3,
  abilities: [
    {
      kind: 'triggered',
      condition: 'beginningOfYourUpkeep',
      optional: true,
      effects: [
        {
          kind: 'putCounters',
          counter: 'charge',
          count: 1,
          target: { kind: 'targetPermanent', filter: { cardTypes: ['artifact'] } },
        },
      ],
    },
  ],
} as never);

const ROCK = parseCard({
  kind: 'artifact',
  id: 'mbs-plain-rock',
  name: 'Plain Rock',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 9 },
  manaCost: { generic: 1 },
  abilities: [],
} as never);

const SMASH = instant('Smash', [{ kind: 'destroyPermanent', target: { kind: 'targetPermanent' } }]);

function settle(from: ReduceResult): ReduceResult {
  let current = from;
  for (let guard = 0; guard < 40; guard += 1) {
    const decision = pendingDecision(current.state);
    if (decision?.kind !== 'priority' || current.state.stack.length === 0) return current;
    current = apply(current, { type: 'passPriority', player: decision.player });
  }
  throw new Error('stack did not settle');
}

function advanceTo(from: ReduceResult, wanted: GameState['turn']['step']): ReduceResult {
  let current = from;
  for (let guard = 0; guard < 80; guard += 1) {
    if (current.state.turn.step === wanted) return current;
    const decision = pendingDecision(current.state);
    if (decision === null) throw new Error(`ended before ${wanted}`);
    const option =
      decision.kind === 'priority'
        ? { type: 'passPriority' as const, player: decision.player }
        : decision.options[0];
    if (option === undefined) throw new Error(`no option before ${wanted}`);
    current = apply(current, option);
  }
  throw new Error(`never reached ${wanted}`);
}

function tokens(state: GameState): readonly ObjectId[] {
  return state.battlefield.filter((oid) => lookupObject(state.objects, oid)?.token === true);
}

function sacrificeDamage(state: GameState, source: ObjectId, target: unknown) {
  return legalActions(state).find(
    (action) =>
      action.type === 'activateAbility' &&
      action.oid === source &&
      JSON.stringify(action.targets) === JSON.stringify([target]),
  );
}

describe('Mortarpod: living weapon and a sacrifice-damage grant', () => {
  it('creates a 0/1 Germ whose sacrifice deals 1 damage to any target', () => {
    const opened = scenario({
      battlefield: lands(FOREST, 2).map((card) => ({ card, controller: 0 as const })),
      hands: [[MORTARPOD], []],
    });
    const cast = settle(
      apply(opened, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(opened.state, 0, 'Mortarpod'),
        targets: [],
      }),
    );
    const [germ] = tokens(cast.state);
    expect(germ).toBeDefined();
    expect([powerOf(cast.state, germ!), toughnessOf(cast.state, germ!)]).toEqual([0, 1]);
    const action = sacrificeDamage(cast.state, germ!, { kind: 'player', player: 1 });
    expect(action).toBeDefined();
    const done = settle(apply(cast, action!));
    expect(done.state.players[1].life).toBe(19);
    expect(done.state.battlefield).not.toContain(germ);
    expect(done.state.battlefield).toContain(oidOf(done.state, 'Mortarpod'));
  });

  it('grants the ability only while attached, and a moved Equipment takes it along', () => {
    const bear = creature('Plain Bear', 2, 2);
    const other = creature('Second Bear', 2, 2);
    const opened = scenario({
      battlefield: [
        { card: MORTARPOD, controller: 0 },
        { card: bear, controller: 0 },
        { card: other, controller: 0 },
        ...lands(FOREST, 4).map((card) => ({ card, controller: 0 as const })),
      ],
    });
    const pod = oidOf(opened.state, 'Mortarpod');
    const first = oidOf(opened.state, 'Plain Bear');
    const second = oidOf(opened.state, 'Second Bear');
    const target = { kind: 'player' as const, player: 1 as const };
    expect(sacrificeDamage(opened.state, first, target)).toBeUndefined();
    const equipTo = (from: ReduceResult, host: ObjectId) => {
      const action = legalActions(from.state).find(
        (candidate) =>
          candidate.type === 'activateAbility' &&
          candidate.oid === pod &&
          candidate.targets.some((chosen) => chosen?.kind === 'permanent' && chosen.oid === host),
      );
      if (action === undefined) throw new Error('equip was not offered');
      return settle(apply(from, action));
    };
    const onFirst = equipTo(opened, first);
    expect(toughnessOf(onFirst.state, first)).toBe(3);
    expect(sacrificeDamage(onFirst.state, first, target)).toBeDefined();
    const onSecond = equipTo(onFirst, second);
    expect(sacrificeDamage(onSecond.state, first, target)).toBeUndefined();
    const action = sacrificeDamage(onSecond.state, second, target);
    expect(action).toBeDefined();
    const done = settle(apply(onSecond, action!));
    expect(done.state.players[1].life).toBe(19);
    expect(done.state.battlefield).not.toContain(second);
  });
});

describe('Rally the Forces: attacking creatures get +1/+0 and gain first strike', () => {
  it('reaches only the creatures attacking when it resolves', () => {
    const attacker = creature('Charging Bear', 2, 2);
    const idle = creature('Idle Bear', 2, 2);
    const opened = scenario({
      battlefield: [
        { card: attacker, controller: 0 },
        { card: idle, controller: 0 },
        ...lands(MOUNTAIN, 3).map((card) => ({ card, controller: 0 as const })),
      ],
      hands: [[RALLY], []],
    });
    const charging = oidOf(opened.state, 'Charging Bear');
    const resting = oidOf(opened.state, 'Idle Bear');
    const attacked = apply(advanceTo(opened, 'declareAttackers'), {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: charging, defender: 1 }],
    });
    const cast = settle(
      apply(attacked, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(attacked.state, 0, 'Rally the Forces'),
        targets: [null, null],
      }),
    );
    expect([powerOf(cast.state, charging), toughnessOf(cast.state, charging)]).toEqual([3, 2]);
    expect(hasKeyword(cast.state, charging, 'firstStrike')).toBe(true);
    expect([powerOf(cast.state, resting), toughnessOf(cast.state, resting)]).toEqual([2, 2]);
    expect(hasKeyword(cast.state, resting, 'firstStrike')).toBe(false);
  });
});

describe('Ichor Wellspring: draw when it enters or is put into a graveyard from the battlefield', () => {
  const handSize = (state: GameState): number => state.players[0].hand.length;

  it('draws once on entering and once on going to the graveyard', () => {
    const opened = scenario({
      battlefield: lands(MOUNTAIN, 4).map((card) => ({ card, controller: 0 as const })),
      hands: [[ICHOR_WELLSPRING, SMASH], []],
    });
    const before = handSize(opened.state);
    const entered = settle(
      apply(opened, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(opened.state, 0, 'Ichor Wellspring'),
        targets: [],
      }),
    );
    expect(handSize(entered.state)).toBe(before - 1 + 1);
    const well = oidOf(entered.state, 'Ichor Wellspring');
    const smashed = settle(
      apply(entered, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(entered.state, 0, 'Smash'),
        targets: [{ kind: 'permanent', oid: well }],
      }),
    );
    expect(smashed.state.battlefield).not.toContain(well);
    expect(handSize(smashed.state)).toBe(before - 1 + 1 - 1 + 1);
  });
});

describe('Vedalken Infuser: a charge counter on target artifact at upkeep', () => {
  const chargeAfterUpkeep = (accept: boolean): number => {
    let current = scenario({
      active: 1,
      turn: 3,
      battlefield: [
        { card: VEDALKEN_INFUSER, controller: 0 },
        { card: ROCK, controller: 0 },
      ],
    });
    const rock = oidOf(current.state, 'Plain Rock');
    for (let guard = 0; guard < 80; guard += 1) {
      const decision = pendingDecision(current.state);
      if (decision === null) break;
      if (decision.kind === 'triggerTargets') {
        current = apply(current, decision.options[0]!);
      } else if (decision.kind === 'priority') {
        if (current.state.turn.active === 0 && current.state.stack.length === 0) break;
        current = apply(current, { type: 'passPriority', player: decision.player });
      } else {
        const answer = decision.options.find(
          (option) => option.type === 'answerOptionalTrigger' && option.accept === accept,
        );
        if (answer === undefined) throw new Error(`unexpected ${decision.kind} decision`);
        current = apply(current, answer);
      }
    }
    return counterCount(lookupObject(current.state.objects, rock)!.counters, 'charge');
  };

  it('puts a charge counter on the chosen artifact when its controller accepts', () => {
    expect(chargeAfterUpkeep(true)).toBe(1);
  });

  it('puts none when its controller declines', () => {
    expect(chargeAfterUpkeep(false)).toBe(0);
  });
});
