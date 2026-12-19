import { describe, expect, it } from 'vitest';
import { parseCard } from '@mtg/dsl';
import {
  pendingDecision,
  powerOf,
  scenario,
  toughnessOf,
  validateAction,
  type GameState,
  type ObjectId,
  type ReduceResult,
} from '@mtg/kernel';
import { creature, FOREST, lands, SWAMP } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

const INFECT = { kind: 'infect' } as const;

const HAND_OF_THE_PRAETORS = parseCard({
  kind: 'creature',
  id: 'm10-hand-of-the-praetors',
  name: 'Hand of the Praetors',
  rarity: 'rare',
  set: { code: 'NPH', collectorNumber: 61 },
  manaCost: { generic: 3, B: 1 },
  colors: ['B'],
  subtypes: ['Phyrexian', 'Zombie'],
  keywordAbilities: [INFECT],
  power: 3,
  toughness: 2,
  abilities: [
    {
      kind: 'static',
      scope: 'otherCreaturesYouControl',
      subtype: null,
      filter: { keywordAbilities: ['infect'] },
      modification: { kind: 'statBonus', power: 1, toughness: 1 },
    },
    {
      kind: 'triggered',
      condition: 'structured',
      event: {
        kind: 'casts',
        subject: { controller: 'you', filter: { cardTypes: ['creature'], keywordAbilities: ['infect'] } },
      },
      effects: [{ kind: 'givePoisonCounters', count: 1, target: { kind: 'targetPlayer' } }],
    },
  ],
});

const TANGLE_ANGLER = parseCard({
  kind: 'creature',
  id: 'm14-tangle-angler',
  name: 'Tangle Angler',
  rarity: 'uncommon',
  set: { code: 'NPH', collectorNumber: 1 },
  manaCost: { generic: 3, G: 1 },
  colors: ['G'],
  subtypes: ['Phyrexian', 'Horror'],
  keywordAbilities: [INFECT],
  power: 1,
  toughness: 5,
  abilities: [
    {
      kind: 'activated',
      cost: { mana: { generic: 0, G: 1 }, tapSelf: false },
      effects: [{ kind: 'blocksSourceThisTurnIfAble', target: { kind: 'targetCreature' } }],
    },
  ],
});

const INFECT_BEAR = creature('Infect Bear', 2, 2, { keywordAbilities: [INFECT] });
const PLAIN_BEAR = creature('Plain Bear', 2, 2);
const FOE_INFECT_BEAR = creature('Foe Infect Bear', 2, 2, { keywordAbilities: [INFECT] });
const GUARD_ONE = creature('Guard One', 2, 2);
const GUARD_TWO = creature('Guard Two', 2, 2);

function settleStack(current: ReduceResult): ReduceResult {
  let walked = current;
  for (let guard = 0; guard < 12; guard += 1) {
    if (walked.state.stack.length === 0) return walked;
    const decision = pendingDecision(walked.state);
    if (decision?.kind !== 'priority') throw new Error(`stack stalled on ${String(decision?.kind)}`);
    walked = apply(walked, { type: 'passPriority', player: decision.player });
  }
  throw new Error('stack did not resolve');
}

function advanceTo(current: ReduceResult, wanted: GameState['turn']['step']): ReduceResult {
  let walked = current;
  for (let guard = 0; guard < 80; guard += 1) {
    if (walked.state.turn.step === wanted) return walked;
    const decision = pendingDecision(walked.state);
    if (decision === null) throw new Error(`ended before ${wanted}`);
    const option =
      decision.kind === 'priority'
        ? { type: 'passPriority' as const, player: decision.player }
        : decision.options[0];
    if (option === undefined) throw new Error(`no ${decision.kind} option before ${wanted}`);
    walked = apply(walked, option);
  }
  throw new Error(`never reached ${wanted}`);
}

function poisonOf(state: GameState, player: 0 | 1): number {
  return state.players[player].poison ?? 0;
}

function castAndSettle(opened: ReduceResult, cardName: string, player: 0 | 1, poisoned: 0 | 1): ReduceResult {
  const cast = apply(opened, {
    type: 'castSpell',
    player,
    oid: handOidOf(opened.state, player, cardName),
    targets: [],
  });
  let walked = cast;
  for (let guard = 0; guard < 12; guard += 1) {
    const decision = pendingDecision(walked.state);
    if (decision === null) break;
    const targeted = decision.options.find(
      (option) =>
        'targets' in option &&
        option.targets.some(
          (target) => target !== null && target.kind === 'player' && target.player === poisoned,
        ),
    );
    if (targeted !== undefined && decision.kind !== 'priority') {
      walked = apply(walked, targeted);
      continue;
    }
    if (decision.kind !== 'priority') {
      const option = decision.options[0];
      if (option === undefined) break;
      walked = apply(walked, option);
      continue;
    }
    if (walked.state.stack.length === 0) break;
    walked = apply(walked, { type: 'passPriority', player: decision.player });
  }
  return walked;
}

describe('Hand of the Praetors: other creatures you control with infect get +1/+1', () => {
  it('pumps your other infect creatures and nothing else', () => {
    const opened = scenario({
      battlefield: [
        { card: HAND_OF_THE_PRAETORS, controller: 0 },
        { card: INFECT_BEAR, controller: 0 },
        { card: PLAIN_BEAR, controller: 0 },
        { card: FOE_INFECT_BEAR, controller: 1 },
      ],
    });
    const hand = oidOf(opened.state, 'Hand of the Praetors');
    const bear = oidOf(opened.state, 'Infect Bear');
    const plain = oidOf(opened.state, 'Plain Bear');
    const foe = oidOf(opened.state, 'Foe Infect Bear');
    expect([powerOf(opened.state, bear), toughnessOf(opened.state, bear)]).toEqual([3, 3]);
    expect([powerOf(opened.state, plain), toughnessOf(opened.state, plain)]).toEqual([2, 2]);
    expect([powerOf(opened.state, foe), toughnessOf(opened.state, foe)]).toEqual([2, 2]);
    expect([powerOf(opened.state, hand), toughnessOf(opened.state, hand)]).toEqual([3, 2]);
  });

  it('pumps an infect creature each Hand of the Praetors: a second one bonuses the first', () => {
    const second = { ...HAND_OF_THE_PRAETORS, id: 'm10-hand-of-the-praetors-2' };
    const opened = scenario({
      battlefield: [
        { card: HAND_OF_THE_PRAETORS, controller: 0 },
        { card: second, controller: 0 },
      ],
    });
    const [first, other] = opened.state.battlefield;
    expect([powerOf(opened.state, first!), toughnessOf(opened.state, first!)]).toEqual([4, 3]);
    expect([powerOf(opened.state, other!), toughnessOf(opened.state, other!)]).toEqual([4, 3]);
  });
});

describe('Hand of the Praetors: whenever you cast a creature spell with infect', () => {
  it('gives the chosen player a poison counter for an infect creature spell', () => {
    const opened = scenario({
      battlefield: [
        { card: HAND_OF_THE_PRAETORS, controller: 0 },
        ...lands(SWAMP, 2).map((card) => ({ card, controller: 0 as const })),
      ],
      hands: [[INFECT_BEAR], []],
    });
    const done = castAndSettle(opened, 'Infect Bear', 0, 1);
    expect(poisonOf(done.state, 1)).toBe(1);
    expect(poisonOf(done.state, 0)).toBe(0);
  });

  it('does not trigger for a creature spell without infect', () => {
    const opened = scenario({
      battlefield: [
        { card: HAND_OF_THE_PRAETORS, controller: 0 },
        ...lands(SWAMP, 2).map((card) => ({ card, controller: 0 as const })),
      ],
      hands: [[PLAIN_BEAR], []],
    });
    const done = castAndSettle(opened, 'Plain Bear', 0, 1);
    expect(poisonOf(done.state, 1)).toBe(0);
    expect(poisonOf(done.state, 0)).toBe(0);
  });

  it('does not trigger when an opponent casts an infect creature spell', () => {
    const opened = scenario({
      active: 1,
      battlefield: [
        { card: HAND_OF_THE_PRAETORS, controller: 0 },
        ...lands(SWAMP, 2).map((card) => ({ card, controller: 1 as const })),
      ],
      hands: [[], [FOE_INFECT_BEAR]],
    });
    const done = castAndSettle(opened, 'Foe Infect Bear', 1, 0);
    expect(poisonOf(done.state, 0)).toBe(0);
    expect(poisonOf(done.state, 1)).toBe(0);
  });
});

function attackWith(start: ReduceResult, attackers: readonly ObjectId[]): ReduceResult {
  const declared = advanceTo(start, 'declareAttackers');
  return apply(declared, {
    type: 'declareAttackers',
    player: 0,
    attackers: attackers.map((oid) => ({ oid, defender: 1 })),
  });
}

function toBlockers(current: ReduceResult): ReduceResult {
  let walked = current;
  for (let guard = 0; guard < 20; guard += 1) {
    if (
      walked.state.turn.step === 'declareBlockers' &&
      pendingDecision(walked.state)?.kind === 'declareBlockers'
    )
      return walked;
    const decision = pendingDecision(walked.state);
    if (decision?.kind !== 'priority') throw new Error('no blocker declaration reached');
    walked = apply(walked, { type: 'passPriority', player: decision.player });
  }
  throw new Error('never reached blockers');
}

function activateAngler(current: ReduceResult, angler: ObjectId, target: ObjectId): ReduceResult {
  return settleStack(
    apply(current, {
      type: 'activateAbility',
      player: 0,
      oid: angler,
      abilityIndex: 0,
      targets: [{ kind: 'permanent', oid: target }],
      sacrifices: [],
    }),
  );
}

describe('Tangle Angler: target creature blocks this creature this turn if able', () => {
  const board = (extra: { readonly attacker2?: boolean } = {}) =>
    scenario({
      battlefield: [
        { card: TANGLE_ANGLER, controller: 0 },
        ...(extra.attacker2 === true
          ? [{ card: { ...TANGLE_ANGLER, id: 'm14-tangle-angler-2' }, controller: 0 as const }]
          : []),
        { card: GUARD_ONE, controller: 1 },
        { card: GUARD_TWO, controller: 1 },
        ...lands(FOREST, 4).map((card) => ({ card, controller: 0 as const })),
      ],
    });

  it('refuses a declaration where the chosen creature does not block the Angler', () => {
    const opened = board();
    const angler = oidOf(opened.state, 'Tangle Angler');
    const chosen = oidOf(opened.state, 'Guard One');
    const other = oidOf(opened.state, 'Guard Two');
    const resolved = activateAngler(opened, angler, chosen);
    const blockers = toBlockers(attackWith(resolved, [angler]));
    const none = validateAction(blockers.state, { type: 'declareBlockers', player: 1, blocks: [] });
    expect(none).not.toBeNull();
    const wrongCreature = validateAction(blockers.state, {
      type: 'declareBlockers',
      player: 1,
      blocks: [{ blocker: other, attacker: angler }],
    });
    expect(wrongCreature).not.toBeNull();
    const required = validateAction(blockers.state, {
      type: 'declareBlockers',
      player: 1,
      blocks: [{ blocker: chosen, attacker: angler }],
    });
    expect(required).toBeNull();
    const bothBlock = validateAction(blockers.state, {
      type: 'declareBlockers',
      player: 1,
      blocks: [
        { blocker: chosen, attacker: angler },
        { blocker: other, attacker: angler },
      ],
    });
    expect(bothBlock).toBeNull();
  });

  it('adds no requirement when the Angler stays home while another creature attacks', () => {
    const opened = scenario({
      battlefield: [
        { card: TANGLE_ANGLER, controller: 0 },
        { card: PLAIN_BEAR, controller: 0 },
        { card: GUARD_ONE, controller: 1 },
        ...lands(FOREST, 2).map((card) => ({ card, controller: 0 as const })),
      ],
    });
    const angler = oidOf(opened.state, 'Tangle Angler');
    const bear = oidOf(opened.state, 'Plain Bear');
    const chosen = oidOf(opened.state, 'Guard One');
    const resolved = activateAngler(opened, angler, chosen);
    const blockers = toBlockers(attackWith(resolved, [bear]));
    expect(validateAction(blockers.state, { type: 'declareBlockers', player: 1, blocks: [] })).toBeNull();
    expect(
      validateAction(blockers.state, {
        type: 'declareBlockers',
        player: 1,
        blocks: [{ blocker: chosen, attacker: bear }],
      }),
    ).toBeNull();
  });

  it('is satisfied by blocking when two Anglers name the same creature only once at most', () => {
    const opened = board({ attacker2: true });
    const [first, second] = opened.state.battlefield.filter((oid) => oid !== undefined);
    const chosen = oidOf(opened.state, 'Guard One');
    let resolved = activateAngler(opened, first!, chosen);
    resolved = activateAngler(resolved, second!, chosen);
    const blockers = toBlockers(attackWith(resolved, [first!, second!]));
    expect(validateAction(blockers.state, { type: 'declareBlockers', player: 1, blocks: [] })).not.toBeNull();
    for (const attacker of [first!, second!]) {
      expect(
        validateAction(blockers.state, {
          type: 'declareBlockers',
          player: 1,
          blocks: [{ blocker: chosen, attacker }],
        }),
      ).toBeNull();
    }
  });

  it('lets the chosen creature block elsewhere only when it cannot block the Angler', () => {
    const flyingAngler = parseCard({
      ...TANGLE_ANGLER,
      id: 'm14-tangle-angler-flyer',
      keywords: ['flying'],
    });
    const opened = scenario({
      battlefield: [
        { card: flyingAngler, controller: 0 },
        { card: GUARD_ONE, controller: 1 },
        ...lands(FOREST, 2).map((card) => ({ card, controller: 0 as const })),
      ],
    });
    const angler = oidOf(opened.state, 'Tangle Angler');
    const chosen = oidOf(opened.state, 'Guard One');
    const resolved = activateAngler(opened, angler, chosen);
    const blockers = toBlockers(attackWith(resolved, [angler]));
    expect(validateAction(blockers.state, { type: 'declareBlockers', player: 1, blocks: [] })).toBeNull();
  });
});
