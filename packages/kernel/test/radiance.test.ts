import { describe, expect, it } from 'vitest';
import type { Card, CardInput } from '@mtg/dsl';
import { parseCard } from '@mtg/dsl';
import type { Action, ReduceResult } from '@mtg/kernel';
import { hasKeyword, legalActions, lookupObject, powerOf, scenario, toughnessOf } from '@mtg/kernel';
import { artifact, creature, lands, MOUNTAIN } from './cards';
import { apply, damageOn, handOidOf, oidOf } from './helpers';

const SCOPE = 'targetAndCreaturesSharingColor';
const TARGET = { kind: 'targetCreature' };

function spell(name: string, cost: object, colors: string[], effects: object[]): Card {
  return parseCard({
    kind: 'instant',
    id: `tst-${name.toLowerCase().replaceAll(' ', '-')}`,
    name,
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 1 },
    colors,
    manaCost: cost,
    effects,
  } as unknown as CardInput);
}

const CLEANSING_BEAM = spell(
  'Cleansing Beam',
  { generic: 4, R: 1 },
  ['R'],
  [{ kind: 'dealDamage', amount: 2, target: TARGET, scope: SCOPE }],
);
const WOJEK_SIREN = spell(
  'Wojek Siren',
  { R: 1 },
  ['R'],
  [{ kind: 'pumpUntilEndOfTurn', power: 1, toughness: 1, target: TARGET, scope: SCOPE }],
);
const SURGE_OF_ZEAL = spell(
  'Surge of Zeal',
  { R: 1 },
  ['R'],
  [{ kind: 'grantKeywordUntilEndOfTurn', keyword: 'haste', target: TARGET, scope: SCOPE }],
);
const RALLY = spell(
  'Rally the Righteous',
  { generic: 1, R: 1 },
  ['R'],
  [
    { kind: 'untapPermanent', target: TARGET, scope: SCOPE },
    { kind: 'pumpUntilEndOfTurn', power: 2, toughness: 0, target: { kind: 'thatCreature' }, scope: SCOPE },
  ],
);
const SHOCK = spell('Plain Shock', { R: 1 }, ['R'], [{ kind: 'dealDamage', amount: 3, target: TARGET }]);

const APOTHECARY = parseCard({
  kind: 'creature',
  id: 'tst-wojek-apothecary',
  name: 'Wojek Apothecary',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 2 },
  colors: ['W'],
  manaCost: { generic: 2, W: 2 },
  subtypes: ['Human', 'Cleric'],
  power: 1,
  toughness: 1,
  abilities: [
    {
      kind: 'activated',
      cost: { mana: {}, tapSelf: true },
      printedAbilityWord: 'Radiance',
      printedSourceReference: 'thisCreature',
      effects: [{ kind: 'preventNextDamage', amount: 1, target: TARGET, scope: SCOPE }],
    },
  ],
} as unknown as CardInput);

const EMBERMAGE = parseCard({
  kind: 'creature',
  id: 'tst-wojek-embermage',
  name: 'Wojek Embermage',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 3 },
  colors: ['R'],
  manaCost: { generic: 3, R: 1 },
  subtypes: ['Human', 'Wizard'],
  power: 1,
  toughness: 2,
  abilities: [
    {
      kind: 'activated',
      cost: { mana: {}, tapSelf: true },
      printedAbilityWord: 'Radiance',
      printedSourceReference: 'thisCreature',
      effects: [{ kind: 'dealDamage', amount: 1, target: TARGET, scope: SCOPE }],
    },
  ],
} as unknown as CardInput);

const RED_A = creature('Red Ally', 3, 6, { cost: { R: 1 } });
const RED_B = creature('Red Enemy', 3, 6, { cost: { generic: 1, R: 1 } });
const WHITE = creature('White Enemy', 3, 6, { cost: { W: 1 } });
const RED_WHITE = creature('Red White Ally', 3, 6, { cost: { R: 1, W: 1 } });
const GREEN = creature('Green Bystander', 3, 6, { cost: { G: 1 } });
const COLORLESS = creature('Colorless Golem', 3, 6, { cost: { generic: 2 }, artifact: true });
const COLORLESS_TWO = creature('Colorless Twin', 3, 6, { cost: { generic: 3 }, artifact: true });
const TRINKET = artifact('Red Trinket', { generic: 1 });

function board(hand: readonly Card[], extra: readonly Card[], mountains = 5): ReduceResult {
  return scenario({
    battlefield: [
      ...lands(MOUNTAIN, mountains).map((card) => ({ card, controller: 0 as const })),
      ...extra.map((card, index) => ({ card, controller: (index % 2) as 0 | 1 })),
    ],
    hands: [hand, []],
  });
}

function settle(start: ReduceResult): ReduceResult {
  let current = start;
  for (let step = 0; step < 6 && current.state.stack.length > 0; step += 1) {
    const pass = legalActions(current.state).find((action) => action.type === 'passPriority');
    if (pass === undefined) break;
    current = apply(current, pass);
  }
  return current;
}

function cast(start: ReduceResult, name: string, target: string, extraSlots = 0): ReduceResult {
  return settle(
    apply(start, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(start.state, 0, name),
      targets: [
        { kind: 'permanent', oid: oidOf(start.state, target) },
        ...Array.from({ length: extraSlots }, () => null),
      ],
    }),
  );
}

describe('Radiance damage: Cleansing Beam', () => {
  const start = board([CLEANSING_BEAM], [RED_A, RED_B, WHITE, RED_WHITE, GREEN, TRINKET]);
  const done = cast(start, 'Cleansing Beam', 'Red Ally');
  const hit = (name: string): number => damageOn(done.state, oidOf(done.state, name));

  it('damages the target and every other red creature, on either side', () => {
    expect(hit('Red Ally')).toBe(2);
    expect(hit('Red Enemy')).toBe(2);
    expect(hit('Red White Ally')).toBe(2);
  });

  it('leaves creatures that share no color with it alone, and noncreatures', () => {
    expect(hit('White Enemy')).toBe(0);
    expect(hit('Green Bystander')).toBe(0);
    expect(damageOn(done.state, oidOf(done.state, 'Red Trinket'))).toBe(0);
  });

  it('reads every color of a multicolored target', () => {
    const second = cast(
      board([CLEANSING_BEAM], [RED_A, RED_B, WHITE, RED_WHITE, GREEN]),
      'Cleansing Beam',
      'Red White Ally',
    );
    const dmg = (name: string): number => damageOn(second.state, oidOf(second.state, name));
    expect([
      dmg('Red Ally'),
      dmg('Red Enemy'),
      dmg('White Enemy'),
      dmg('Red White Ally'),
      dmg('Green Bystander'),
    ]).toEqual([2, 2, 2, 2, 0]);
  });

  it('shares nothing with colorless creatures, so a colorless target is alone', () => {
    const third = cast(
      board([CLEANSING_BEAM], [COLORLESS, RED_B, COLORLESS_TWO]),
      'Cleansing Beam',
      'Colorless Golem',
    );
    const dmg = (name: string): number => damageOn(third.state, oidOf(third.state, name));
    expect([dmg('Colorless Golem'), dmg('Colorless Twin'), dmg('Red Enemy')]).toEqual([2, 0, 0]);
  });
});

describe('Radiance pump, keyword and untap', () => {
  it('gives +1/+1 to the target and its color mates only', () => {
    const done = cast(board([WOJEK_SIREN], [WHITE, RED_A, RED_WHITE, GREEN]), 'Wojek Siren', 'White Enemy');
    const stats = (name: string): number[] => [
      powerOf(done.state, oidOf(done.state, name)),
      toughnessOf(done.state, oidOf(done.state, name)),
    ];
    expect([
      stats('White Enemy'),
      stats('Red White Ally'),
      stats('Red Ally'),
      stats('Green Bystander'),
    ]).toEqual([
      [4, 7],
      [4, 7],
      [3, 6],
      [3, 6],
    ]);
  });

  it('gives haste to the target and its color mates only', () => {
    const done = cast(board([SURGE_OF_ZEAL], [RED_A, RED_B, GREEN], 1), 'Surge of Zeal', 'Red Ally');
    const haste = (name: string): boolean => hasKeyword(done.state, oidOf(done.state, name), 'haste');
    expect([haste('Red Ally'), haste('Red Enemy'), haste('Green Bystander')]).toEqual([true, true, false]);
  });

  it('untaps the target and its color mates, then pumps those same creatures +2/+0', () => {
    const tappedRedAlly = { ...RED_A };
    const start = scenario({
      battlefield: [
        ...lands(MOUNTAIN, 3).map((card) => ({ card, controller: 0 as const })),
        { card: tappedRedAlly, controller: 0 as const, tapped: true },
        { card: RED_B, controller: 1 as const, tapped: true },
        { card: GREEN, controller: 1 as const, tapped: true },
      ],
      hands: [[RALLY], []],
    });
    const done = cast(start, 'Rally the Righteous', 'Red Ally', 1);
    const tapped = (name: string): boolean =>
      lookupObject(done.state.objects, oidOf(done.state, name))?.tapped === true;
    expect([tapped('Red Ally'), tapped('Red Enemy'), tapped('Green Bystander')]).toEqual([
      false,
      false,
      true,
    ]);
    const power = (name: string): number => powerOf(done.state, oidOf(done.state, name));
    expect([power('Red Ally'), power('Red Enemy'), power('Green Bystander')]).toEqual([5, 5, 3]);
  });
});

describe('Radiance activated abilities', () => {
  function activate(start: ReduceResult, source: string, target: string): ReduceResult {
    const wanted = oidOf(start.state, target);
    const action = legalActions(start.state).find(
      (option): option is Extract<Action, { type: 'activateAbility' }> =>
        option.type === 'activateAbility' &&
        option.oid === oidOf(start.state, source) &&
        option.targets[0]?.kind === 'permanent' &&
        option.targets[0].oid === wanted,
    );
    if (action === undefined) throw new Error(`${source} cannot be activated on ${target}`);
    return settle(apply(start, action));
  }

  it('Wojek Embermage pings the target and its color mates for 1', () => {
    const start = board([], [EMBERMAGE, RED_B, WHITE, RED_A], 0);
    const done = activate(start, 'Wojek Embermage', 'Red Enemy');
    const dmg = (name: string): number => damageOn(done.state, oidOf(done.state, name));
    expect([dmg('Wojek Embermage'), dmg('Red Enemy'), dmg('Red Ally'), dmg('White Enemy')]).toEqual([
      1, 1, 1, 0,
    ]);
  });

  it('Wojek Apothecary shields the target and its color mates by 1 each, this turn', () => {
    const start = board([SHOCK, SHOCK], [APOTHECARY, WHITE, RED_A, GREEN], 2);
    const shielded = activate(start, 'Wojek Apothecary', 'Wojek Apothecary');
    const hit = cast(shielded, 'Plain Shock', 'White Enemy');
    expect(damageOn(hit.state, oidOf(hit.state, 'White Enemy'))).toBe(2);
    const again = settle(
      apply(hit, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(hit.state, 0, 'Plain Shock'),
        targets: [{ kind: 'permanent', oid: oidOf(hit.state, 'Green Bystander') }],
      }),
    );
    expect(damageOn(again.state, oidOf(again.state, 'Green Bystander'))).toBe(3);
  });
});
