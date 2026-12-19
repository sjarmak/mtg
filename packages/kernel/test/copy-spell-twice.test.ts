import { parseCard, renderOracleText, safeParseCard, type CardInput } from '@mtg/dsl';
import {
  beginTrace,
  legalActions,
  pendingDecision,
  placeCounters,
  scenario,
  type Action,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { instant, ISLAND, lands } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

const COPY_ONCE = {
  kind: 'activated',
  cost: { mana: { U: 2 }, tapSelf: true },
  effects: [{ kind: 'copySpell', spellFilter: { cardTypes: ['instant', 'sorcery'] } }],
};
const COPY_TWICE = {
  kind: 'activated',
  cost: { mana: { U: 2 }, tapSelf: true },
  effects: [{ kind: 'copySpell', spellFilter: { cardTypes: ['instant', 'sorcery'] }, copies: 2 }],
};

const ECHO_MAGE_INPUT = {
  kind: 'creature',
  id: 'rtr-echo-mage-kernel',
  name: 'Echo Mage',
  rarity: 'rare',
  set: { code: 'ZEN', collectorNumber: 66 },
  manaCost: { generic: 1, U: 2 },
  colors: ['U'],
  subtypes: ['Human', 'Wizard'],
  power: 2,
  toughness: 3,
  levelUp: {
    mana: { generic: 1, U: 1 },
    tiers: [
      { minimum: 2, power: 2, toughness: 4, keywords: [], abilities: [COPY_ONCE] },
      { minimum: 4, power: 2, toughness: 5, keywords: [], abilities: [COPY_TWICE] },
    ],
  },
} as unknown as CardInput;

const ECHO_MAGE = parseCard(ECHO_MAGE_INPUT);
const SPARK = instant(
  'Echo Probe Spark',
  [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }],
  {},
);

function pass(from: ReduceResult): ReduceResult {
  const decision = pendingDecision(from.state);
  if (decision?.kind !== 'priority')
    throw new Error(`priority unavailable at ${decision?.kind ?? 'nothing'}`);
  return apply(from, { type: 'passPriority', player: decision.player });
}

function stackedSpark(levels: number): { readonly current: ReduceResult; readonly spark: string } {
  const start = scenario({
    active: 1,
    battlefield: [
      { card: ECHO_MAGE, controller: 0 },
      ...lands(ISLAND, 2).map((card) => ({ card, controller: 0 as const })),
    ],
    hands: [[], [SPARK]],
  });
  const echo = oidOf(start.state, ECHO_MAGE.name);
  const leveled = placeCounters(beginTrace(start.state), echo, 'level', levels);
  const spark = handOidOf(start.state, 1, SPARK.name);
  const cast = apply(
    { state: leveled.state, events: start.events },
    { type: 'castSpell', player: 1, oid: spark, targets: [{ kind: 'player', player: 0 }] },
  );
  return { current: pass(cast), spark };
}

function copyAbility(
  state: ReduceResult['state'],
  spark: string,
): Extract<Action, { type: 'activateAbility' }> {
  const echo = oidOf(state, ECHO_MAGE.name);
  const found = legalActions(state).find(
    (action): action is Extract<Action, { type: 'activateAbility' }> =>
      action.type === 'activateAbility' &&
      action.oid === echo &&
      action.targets[0]?.kind === 'spell' &&
      action.targets[0].oid === spark,
  );
  if (found === undefined) throw new Error('Echo Mage did not offer to copy the spell');
  return found;
}

function retargetAt(current: ReduceResult, player: 0 | 1): Action {
  const decision = pendingDecision(current.state);
  if (decision?.kind !== 'spellTargets') throw new Error(`expected a target choice, got ${decision?.kind}`);
  const chosen = decision.options.find(
    (action) =>
      action.type === 'chooseSpellTargets' &&
      action.targets[0]?.kind === 'player' &&
      action.targets[0].player === player,
  );
  if (chosen === undefined) throw new Error('no retarget option at that player');
  return chosen;
}

const copies = (state: ReduceResult['state']) =>
  state.stack.filter((entry) => entry.copiedSpell !== undefined);

describe('Echo Mage prints the Oracle text', () => {
  it('renders both level bands', () => {
    expect(renderOracleText(ECHO_MAGE)).toBe(
      'Level up {1}{U} ({1}{U}: Put a level counter on this. Level up only as a sorcery.)\n' +
        'LEVEL 2-3\n2/4\n{U}{U}, {T}: Copy target instant or sorcery spell. You may choose new targets for the copy.\n' +
        'LEVEL 4+\n2/5\n{U}{U}, {T}: Copy target instant or sorcery spell twice. You may choose new targets for the copies.',
    );
  });

  it('refuses a twice-copy that is also selected by its controller', () => {
    const parsed = safeParseCard({
      kind: 'instant',
      id: 'twice-selected',
      name: 'Twice Selected',
      rarity: 'rare',
      set: { code: 'TST', collectorNumber: 1 },
      manaCost: { U: 2 },
      colors: ['U'],
      effects: [
        {
          kind: 'copySpell',
          spellFilter: { cardTypes: ['instant', 'sorcery'] },
          spellSelection: 'targetSpellYouControl',
          copies: 2,
        },
      ],
    });
    expect(parsed.ok).toBe(false);
  });
});

describe('Echo Mage copies a spell once at levels 2-3 and twice at 4+ (CR 707.10)', () => {
  it('makes one copy at level 2 and asks for its targets once', () => {
    const { current: stacked, spark } = stackedSpark(2);
    let current = apply(stacked, copyAbility(stacked.state, spark));
    current = pass(pass(current));
    current = apply(current, retargetAt(current, 1));
    expect(pendingDecision(current.state)?.kind).toBe('priority');
    expect(copies(current.state)).toHaveLength(1);
  });

  it('makes two copies at level 4, aiming each separately, and never touches the original', () => {
    const { current: stacked, spark } = stackedSpark(4);
    let current = apply(stacked, copyAbility(stacked.state, spark));
    current = pass(pass(current));
    current = apply(current, retargetAt(current, 1));
    expect(copies(current.state)).toHaveLength(1);
    expect(pendingDecision(current.state)?.kind).toBe('spellTargets');
    current = apply(current, retargetAt(current, 0));
    expect(pendingDecision(current.state)?.kind).toBe('priority');
    const made = copies(current.state);
    expect(made).toHaveLength(2);
    expect(made.map((entry) => entry.targets[0])).toEqual([
      { kind: 'player', player: 1 },
      { kind: 'player', player: 0 },
    ]);
    expect(made.every((entry) => entry.copiedSpell?.copiedFrom === spark)).toBe(true);
    expect(current.state.stack.find((entry) => entry.oid === spark)?.targets).toEqual([
      { kind: 'player', player: 0 },
    ]);
  });
});
