import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, validateCard, type CardInput } from '@mtg/dsl';
import {
  derivedCharacteristics,
  getObject,
  legalActions,
  reduce,
  reduceAll,
  scenario,
  type GameState,
  type ObjectId,
  type PlayerId,
} from '@mtg/kernel';
import { artifact, creature, FOREST, instant, lands, MOUNTAIN, sorcery } from './cards';
import { damageOn } from './helpers';

const metalcraft = {
  kind: 'countComparison',
  count: {
    kind: 'filteredCount',
    zone: 'battlefield',
    whose: 'you',
    filter: { cardTypes: ['artifact'] },
  },
  comparison: 'GE',
  threshold: 3,
};

const galvanicBlast = (): CardInput =>
  ({
    kind: 'instant',
    id: 'tst-galvanic-blast',
    name: 'Galvanic Blast',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { R: 1 },
    colors: ['R'],
    effects: [
      {
        kind: 'dealDamage',
        amount: 2,
        target: { kind: 'anyTarget' },
        insteadIf: { condition: metalcraft, abilityWord: 'Metalcraft', amount: 4 },
      },
    ],
  }) as unknown as CardInput;

const mirranMettle = (): CardInput =>
  ({
    kind: 'instant',
    id: 'tst-mirran-mettle',
    name: 'Mirran Mettle',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 2 },
    manaCost: { G: 1 },
    colors: ['G'],
    effects: [
      {
        kind: 'pumpUntilEndOfTurn',
        power: 2,
        toughness: 2,
        target: { kind: 'targetCreature' },
        insteadIf: { condition: metalcraft, abilityWord: 'Metalcraft', power: 4, toughness: 4 },
      },
    ],
  }) as unknown as CardInput;

const feedTheClan = (): CardInput =>
  ({
    kind: 'instant',
    id: 'tst-feed',
    name: 'Feed the Clan',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 3 },
    manaCost: { generic: 1, G: 1 },
    colors: ['G'],
    effects: [
      {
        kind: 'gainLife',
        amount: 5,
        target: { kind: 'noTarget' },
        insteadIf: { condition: metalcraft, abilityWord: 'Metalcraft', amount: 10 },
      },
    ],
  }) as unknown as CardInput;

const find = (state: GameState, name: string): ObjectId =>
  state.battlefield.find((id) => getObject(state, id).card.name === name)!;

function board(card: CardInput, artifacts: number): GameState {
  return scenario({
    active: 0,
    battlefield: [
      ...lands((card as { colors?: string[] }).colors?.[0] === 'G' ? FOREST : MOUNTAIN, 3).map((land) => ({
        card: land,
        controller: 0 as PlayerId,
      })),
      ...Array.from({ length: artifacts }, (_, i) => ({
        card: artifact(`Trinket ${i}`),
        controller: 0 as PlayerId,
      })),
      { card: creature('Bear', 2, 2), controller: 0 },
      { card: creature('Wall', 0, 9), controller: 1 },
    ],
    hands: [[parseCard(card)], []],
  }).state;
}

function castAt(state: GameState, pick: (a: ReturnType<typeof legalActions>[number]) => boolean): GameState {
  const cast = legalActions(state).find((a) => a.type === 'castSpell' && pick(a))!;
  return reduceAll(reduce(state, cast).state, [
    { type: 'passPriority', player: 0 },
    { type: 'passPriority', player: 1 },
  ]).state;
}

describe('"<effect>. Metalcraft — <effect, bigger> instead if you control three or more artifacts" (CR 608.2c)', () => {
  it('renders both sentences', () => {
    const blast = parseCard(galvanicBlast());
    expect(validateCard(blast)).toEqual([]);
    expect(renderOracleText(blast)).toBe(
      'Galvanic Blast deals 2 damage to any target.\nMetalcraft — Galvanic Blast deals 4 damage instead if you control three or more artifacts.',
    );
    expect(renderOracleText(parseCard(mirranMettle()))).toBe(
      'Target creature gets +2/+2 until end of turn.\nMetalcraft — That creature gets +4/+4 until end of turn instead if you control three or more artifacts.',
    );
    expect(renderOracleText(parseCard(feedTheClan()))).toBe(
      'You gain 5 life.\nMetalcraft — You gain 10 life instead if you control three or more artifacts.',
    );
  });

  it.each([
    [2, 2],
    [3, 4],
    [4, 4],
  ])('with %i artifacts Galvanic Blast deals %i to the creature', (artifacts, damage) => {
    const state = board(galvanicBlast(), artifacts);
    const wall = find(state, 'Wall');
    const done = castAt(
      state,
      (a) => a.type === 'castSpell' && a.targets[0]?.kind === 'permanent' && a.targets[0].oid === wall,
    );
    expect(damageOn(done, wall)).toBe(damage);
  });

  it.each([
    [2, 2],
    [3, 4],
  ])('with %i artifacts Mirran Mettle gives a +%i bonus', (artifacts, bonus) => {
    const state = board(mirranMettle(), artifacts);
    const bear = find(state, 'Bear');
    const done = castAt(
      state,
      (a) => a.type === 'castSpell' && a.targets[0]?.kind === 'permanent' && a.targets[0].oid === bear,
    );
    const derived = derivedCharacteristics(done).get(bear)!;
    expect([derived.power, derived.toughness]).toEqual([2 + bonus, 2 + bonus]);
  });

  it.each([
    [2, 5],
    [3, 10],
  ])('with %i artifacts Feed the Clan gains %i life', (artifacts, gained) => {
    const state = board(feedTheClan(), artifacts);
    const done = castAt(state, () => true);
    expect(done.players[0].life).toBe(state.players[0].life + gained);
  });
});

const turnHistory = (
  condition: { kind: string },
  abilityWord: string,
  effect: Record<string, unknown>,
  name: string,
  mana = 3,
): CardInput =>
  ({
    kind: 'instant',
    id: `tst-${name.toLowerCase().replaceAll(' ', '-')}`,
    name,
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 9 },
    manaCost: { generic: mana },
    colors: [],
    effects: [
      {
        ...effect,
        insteadIf: {
          condition,
          abilityWord,
          ...(effect.kind === 'dealDamage' ? { amount: 5 } : { amount: 8 }),
        },
      },
    ],
  }) as unknown as CardInput;

const volley = () =>
  turnHistory(
    { kind: 'creatureDiedThisTurn' },
    'Morbid',
    { kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' } },
    'Brimstone Volley',
  );
const rest = () =>
  turnHistory(
    { kind: 'landEnteredThisTurn' },
    'Landfall',
    { kind: 'gainLife', amount: 4, target: { kind: 'targetPlayer' } },
    'Rest for the Weary',
    1,
  );
const blast = () =>
  turnHistory(
    { kind: 'controllerAttackedThisTurn' },
    'Raid',
    { kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' } },
    'Raid Blast',
  );

const pass = (state: GameState): GameState =>
  reduceAll(state, [
    { type: 'passPriority', player: 0 },
    { type: 'passPriority', player: 1 },
  ]).state;

const castOn = (state: GameState, oid: ObjectId, name: string): GameState => {
  const cast = legalActions(state).find(
    (a) =>
      a.type === 'castSpell' &&
      getObject(state, a.oid).card.name === name &&
      a.targets[0]?.kind === 'permanent' &&
      a.targets[0].oid === oid,
  )!;
  return pass(reduce(state, cast).state);
};

describe('turn-history conditions behind "instead if" (CR 700.4, 207.2c)', () => {
  it('renders the printed lines', () => {
    expect(renderOracleText(parseCard(volley()))).toBe(
      'Brimstone Volley deals 3 damage to any target.\nMorbid — Brimstone Volley deals 5 damage instead if a creature died this turn.',
    );
    expect(renderOracleText(parseCard(rest()))).toBe(
      'Target player gains 4 life.\nLandfall — That player gains 8 life instead if you had a land enter the battlefield under your control this turn.',
    );
    expect(renderOracleText(parseCard(blast()))).toBe(
      'Raid Blast deals 3 damage to any target.\nRaid — Raid Blast deals 5 damage instead if you attacked this turn.',
    );
  });

  it('Morbid counts a creature that died earlier this turn, not one that merely took damage', () => {
    const start = scenario({
      active: 0,
      battlefield: [
        ...lands(MOUNTAIN, 6).map((land) => ({ card: land, controller: 0 as PlayerId })),
        { card: creature('Rat', 1, 1), controller: 1 },
        { card: creature('Wall', 0, 9), controller: 1 },
      ],
      hands: [[parseCard(volley()), parseCard(volley())], []],
    }).state;
    const wall = find(start, 'Wall');
    const first = castOn(start, wall, 'Brimstone Volley');
    expect(damageOn(first, wall)).toBe(3);
    const second = castOn(first, find(first, 'Rat'), 'Brimstone Volley');
    expect(first.battlefield).toContain(find(first, 'Rat'));
    expect(second.battlefield.some((id) => getObject(second, id).card.name === 'Rat')).toBe(false);
    const third = castOn(
      scenario({
        active: 0,
        battlefield: [
          ...lands(MOUNTAIN, 6).map((land) => ({ card: land, controller: 0 as PlayerId })),
          { card: creature('Rat', 1, 1), controller: 1 },
          { card: creature('Wall', 0, 9), controller: 1 },
        ],
        hands: [[parseCard(volley()), parseCard(volley())], []],
      }).state,
      find(start, 'Rat'),
      'Brimstone Volley',
    );
    const wallAfterDeath = find(third, 'Wall');
    const fourth = castOn(third, wallAfterDeath, 'Brimstone Volley');
    expect(damageOn(fourth, wallAfterDeath)).toBe(5);
  });

  it('Landfall counts a land that entered under your control this turn', () => {
    const start = scenario({
      active: 0,
      battlefield: lands(MOUNTAIN, 1).map((land) => ({ card: land, controller: 0 as PlayerId })),
      hands: [[parseCard(rest()), parseCard(rest()), MOUNTAIN], []],
    }).state;
    const castRest = (state: GameState): GameState =>
      pass(
        reduce(
          state,
          legalActions(state).find(
            (a) =>
              a.type === 'castSpell' &&
              getObject(state, a.oid).card.name === 'Rest for the Weary' &&
              a.targets[0]?.kind === 'player' &&
              a.targets[0].player === 0,
          )!,
        ).state,
      );
    const before = castRest(start);
    expect(before.players[0].life - start.players[0].life).toBe(4);
    const landOid = before.players[0].hand.find((id) => getObject(before, id).card.name === 'Mountain')!;
    const played = reduce(before, { type: 'playLand', player: 0, oid: landOid }).state;
    const after = castRest(played);
    expect(after.players[0].life - played.players[0].life).toBe(8);
  });

  it('Raid counts a declared attack, not merely having creatures', () => {
    const base = scenario({
      active: 0,
      battlefield: [
        ...lands(MOUNTAIN, 6).map((land) => ({ card: land, controller: 0 as PlayerId })),
        { card: creature('Bear', 2, 2), controller: 0 },
        { card: creature('Wall', 0, 9), controller: 1 },
      ],
      hands: [[parseCard(blast())], []],
    }).state;
    const wall = find(base, 'Wall');
    expect(damageOn(castOn(base, wall, 'Raid Blast'), wall)).toBe(3);
    const combat = {
      ...base,
      turn: {
        ...base.turn,
        step: 'declareAttackers' as const,
        priority: null,
        awaiting: 'attackers' as const,
        awaitingPlayer: 0 as const,
      },
    };
    const declared = reduce(combat, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: find(base, 'Bear'), defender: 1 }],
    }).state;
    expect(damageOn(castOn(declared, wall, 'Raid Blast'), wall)).toBe(5);
  });
});

describe('spell mastery behind "instead if" (CR 207.2c)', () => {
  const mastery = {
    kind: 'countComparison',
    count: {
      kind: 'filteredCount',
      zone: 'graveyard',
      whose: 'you',
      filter: { cardTypes: ['instant', 'sorcery'] },
    },
    comparison: 'GE',
    threshold: 2,
  };
  const impulse = (): CardInput =>
    ({
      kind: 'instant',
      id: 'tst-fiery-impulse',
      name: 'Fiery Impulse',
      rarity: 'common',
      set: { code: 'TST', collectorNumber: 10 },
      manaCost: { R: 1 },
      colors: ['R'],
      effects: [
        {
          kind: 'dealDamage',
          amount: 2,
          target: { kind: 'targetCreature' },
          insteadIf: { condition: mastery, abilityWord: 'Spell mastery', amount: 3 },
        },
      ],
    }) as unknown as CardInput;
  const run = (graveyard: ReturnType<typeof instant>[]): number => {
    const start = scenario({
      active: 0,
      battlefield: [
        ...lands(MOUNTAIN, 1).map((land) => ({ card: land, controller: 0 as PlayerId })),
        { card: creature('Wall', 0, 9), controller: 1 },
      ],
      hands: [[parseCard(impulse())], []],
      graveyards: [graveyard, []],
    }).state;
    const wall = find(start, 'Wall');
    return damageOn(castOn(start, wall, 'Fiery Impulse'), wall);
  };

  it('renders the printed lines', () => {
    expect(renderOracleText(parseCard(impulse()))).toBe(
      'Fiery Impulse deals 2 damage to target creature.\nSpell mastery — Fiery Impulse deals 3 damage instead if there are two or more instant and/or sorcery cards in your graveyard.',
    );
  });

  it('counts instants and sorceries together, not creatures, and not the spell itself', () => {
    const strike = [{ kind: 'dealDamage', amount: 1, target: { kind: 'anyTarget' } }] as never;
    const bolt = () => instant('Old Bolt', strike);
    expect(run([])).toBe(2);
    expect(run([bolt()])).toBe(2);
    expect(run([bolt(), creature('Corpse', 1, 1) as never])).toBe(2);
    expect(run([bolt(), sorcery('Old Rite', strike) as never])).toBe(3);
    expect(run([bolt(), bolt()])).toBe(3);
  });
});

describe('condition-first printing of "instead" (Landfall, Spell mastery)', () => {
  const first = (
    condition: object,
    abilityWord: string,
    effect: object,
    amount: number,
    name: string,
    target: object,
  ) =>
    renderOracleText(
      parseCard({
        kind: 'instant',
        id: `tst-${name.toLowerCase().replaceAll(' ', '-')}`,
        name,
        rarity: 'common',
        set: { code: 'TST', collectorNumber: 11 },
        manaCost: { generic: 1 },
        colors: [],
        effects: [
          { ...effect, target, insteadIf: { condition, abilityWord, amount, printedConditionFirst: true } },
        ],
      } as unknown as CardInput),
    );
  const landfall = { kind: 'landEnteredThisTurn' };
  const mastery = {
    kind: 'countComparison',
    count: {
      kind: 'filteredCount',
      zone: 'graveyard',
      whose: 'you',
      filter: { cardTypes: ['instant', 'sorcery'] },
    },
    comparison: 'GE',
    threshold: 2,
  };

  it('prints the condition first for a life gain', () => {
    expect(
      first(landfall, 'Landfall', { kind: 'gainLife', amount: 4 }, 8, 'Rest for the Weary', {
        kind: 'targetPlayer',
      }),
    ).toBe(
      'Target player gains 4 life.\nLandfall — If you had a land enter the battlefield under your control this turn, that player gains 8 life instead.',
    );
  });

  it('keeps the card name capitalized for damage', () => {
    expect(
      first(mastery, 'Spell mastery', { kind: 'dealDamage', amount: 2 }, 3, 'Fiery Impulse', {
        kind: 'targetCreature',
      }),
    ).toBe(
      'Fiery Impulse deals 2 damage to target creature.\nSpell mastery — If there are two or more instant and/or sorcery cards in your graveyard, Fiery Impulse deals 3 damage instead.',
    );
  });

  it('prints a pump condition-first with the verb kept', () => {
    const groundswell = parseCard({
      kind: 'instant',
      id: 'tst-groundswell',
      name: 'Groundswell',
      rarity: 'common',
      set: { code: 'TST', collectorNumber: 12 },
      manaCost: { G: 1 },
      colors: ['G'],
      effects: [
        {
          kind: 'pumpUntilEndOfTurn',
          power: 2,
          toughness: 2,
          target: { kind: 'targetCreature' },
          insteadIf: {
            condition: landfall,
            abilityWord: 'Landfall',
            power: 4,
            toughness: 4,
            printedConditionFirst: true,
          },
        },
      ],
    } as unknown as CardInput);
    expect(renderOracleText(groundswell)).toBe(
      'Target creature gets +2/+2 until end of turn.\nLandfall — If you had a land enter the battlefield under your control this turn, that creature gets +4/+4 until end of turn instead.',
    );
  });
});

describe('counters and draw behind "instead if" (Hunger of the Howlpack, Mysteries of the Deep)', () => {
  const morbid = { kind: 'creatureDiedThisTurn' };
  const landfall = { kind: 'landEnteredThisTurn' };
  const card = (name: string, effect: object, insteadIf: object, cost = { generic: 1 }): CardInput =>
    ({
      kind: 'instant',
      id: `tst-${name.toLowerCase().replaceAll(' ', '-')}`,
      name,
      rarity: 'common',
      set: { code: 'TST', collectorNumber: 13 },
      manaCost: cost,
      colors: [],
      effects: [{ ...effect, insteadIf }],
    }) as unknown as CardInput;
  const hunger = () =>
    card(
      'Hunger of the Howlpack',
      { kind: 'putCounters', counter: 'plusOnePlusOne', count: 1, target: { kind: 'targetCreature' } },
      { condition: morbid, abilityWord: 'Morbid', count: 3 },
    );
  const mysteries = () =>
    card(
      'Mysteries of the Deep',
      { kind: 'drawCards', count: 2, target: { kind: 'noTarget' } },
      { condition: landfall, abilityWord: 'Landfall', count: 3, printedConditionFirst: true },
    );

  it('renders both lines', () => {
    expect(renderOracleText(parseCard(hunger()))).toBe(
      'Put a +1/+1 counter on target creature.\nMorbid — Put three +1/+1 counters on that creature instead if a creature died this turn.',
    );
    expect(renderOracleText(parseCard(mysteries()))).toBe(
      'Draw two cards.\nLandfall — If you had a land enter the battlefield under your control this turn, draw three cards instead.',
    );
  });

  it('places one counter without a death and three with one', () => {
    const board = () =>
      scenario({
        active: 0,
        battlefield: [
          ...lands(MOUNTAIN, 4).map((land) => ({ card: land, controller: 0 as PlayerId })),
          { card: creature('Bear', 2, 2), controller: 0 },
          { card: creature('Rat', 1, 1), controller: 1 },
        ],
        hands: [
          [
            parseCard(hunger()),
            parseCard(
              card(
                'Zap',
                { kind: 'dealDamage', amount: 5, target: { kind: 'targetCreature' } },
                { condition: morbid, amount: 5 },
              ),
            ),
          ],
          [],
        ],
      }).state;
    const start = board();
    const bear = find(start, 'Bear');
    const plain = castOn(start, bear, 'Hunger of the Howlpack');
    expect(derivedCharacteristics(plain).get(bear)!.power).toBe(3);
    const afterDeath = castOn(start, find(start, 'Rat'), 'Zap');
    const boosted = castOn(afterDeath, bear, 'Hunger of the Howlpack');
    expect(derivedCharacteristics(boosted).get(bear)!.power).toBe(5);
  });

  it('draws two without a land and three after one', () => {
    const lib = Array.from({ length: 6 }, (_, i) => creature(`Lib ${i}`, 1, 1));
    const start = scenario({
      active: 0,
      battlefield: lands(MOUNTAIN, 1).map((land) => ({ card: land, controller: 0 as PlayerId })),
      hands: [[parseCard(mysteries()), parseCard(mysteries()), MOUNTAIN], []],
      libraries: [lib, []],
    } as never).state;
    const cast = (state: GameState): GameState =>
      pass(
        reduce(
          state,
          legalActions(state).find(
            (a) => a.type === 'castSpell' && getObject(state, a.oid).card.name === 'Mysteries of the Deep',
          )!,
        ).state,
      );
    const handBefore = start.players[0].hand.length;
    const first = cast(start);
    expect(first.players[0].hand.length).toBe(handBefore - 1 + 2);
    const land = first.players[0].hand.find((id) => getObject(first, id).card.name === 'Mountain')!;
    const played = reduce(first, { type: 'playLand', player: 0, oid: land }).state;
    const second = cast(played);
    expect(second.players[0].hand.length).toBe(played.players[0].hand.length - 1 + 3);
  });
});
