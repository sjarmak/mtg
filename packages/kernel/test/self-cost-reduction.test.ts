import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, type CardInput } from '@mtg/dsl';
import { legalActions, scenario, type PlayerId } from '@mtg/kernel';
import { artifact, creature, lands, MOUNTAIN, PLAINS } from './cards';

const spell = (name: string, generic: number, selfCostReduction: object): CardInput =>
  ({
    kind: 'instant',
    id: `tst-${name.toLowerCase().replaceAll(' ', '-')}`,
    name,
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 14 },
    manaCost: { generic },
    colors: [],
    selfCostReduction,
    effects: [{ kind: 'dealDamage', amount: 1, target: { kind: 'anyTarget' } }],
  }) as unknown as CardInput;

const wizardsLightning = spell('Wizards Lightning', 3, {
  amount: 2,
  condition: { kind: 'controlsSubtype', subtype: 'Wizard', atLeast: 1 },
});
const perArtifact = spell('Stone Idol', 4, {
  amount: 1,
  forEach: { kind: 'filteredCount', zone: 'battlefield', whose: 'you', filter: { cardTypes: ['artifact'] } },
});

const castable = (card: CardInput, land: number, permanents: ReturnType<typeof artifact>[]): boolean => {
  const state = scenario({
    active: 0,
    battlefield: [
      ...lands(MOUNTAIN, land).map((c) => ({ card: c, controller: 0 as PlayerId })),
      ...permanents.map((c) => ({ card: c, controller: 0 as PlayerId })),
    ],
    hands: [[parseCard(card)], []],
  }).state;
  return legalActions(state).some((a) => a.type === 'castSpell');
};

describe('a spell that costs less to cast on its own condition (CR 601.2f)', () => {
  it('prints the Oracle lines', () => {
    expect(renderOracleText(parseCard(wizardsLightning))).toContain(
      'This spell costs {2} less to cast if you control a Wizard.',
    );
    expect(renderOracleText(parseCard(perArtifact))).toContain(
      'This spell costs {1} less to cast for each artifact you control.',
    );
  });

  it('{3} with one land is castable only while you control a Wizard', () => {
    const wizard = creature('Apprentice', 1, 1, { subtypes: ['Wizard'] } as never);
    expect(castable(wizardsLightning, 1, [])).toBe(false);
    expect(castable(wizardsLightning, 1, [wizard as never])).toBe(true);
    expect(castable(wizardsLightning, 0, [wizard as never])).toBe(false);
  });

  it('{4} with one land needs three artifacts, one cheaper per artifact', () => {
    const arts = (n: number) => Array.from({ length: n }, (_, i) => artifact(`Trinket ${i}`));
    expect(castable(perArtifact, 1, arts(2))).toBe(false);
    expect(castable(perArtifact, 1, arts(3))).toBe(true);
    expect(castable(perArtifact, 3, arts(1))).toBe(true);
  });
});

const reducer = (kind: 'artifact' | 'enchantment', name: string, costReduction: object): CardInput =>
  ({
    kind,
    id: `tst-${name.toLowerCase().replaceAll(' ', '-')}`,
    name,
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 15 },
    manaCost: { generic: 3 },
    colors: [],
    costReduction,
    abilities: [],
  }) as unknown as CardInput;

const dragon = (name: string, cost: object, colors: string[]) =>
  parseCard({
    kind: 'creature',
    id: `tst-${name.toLowerCase().replaceAll(' ', '-')}`,
    name,
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 16 },
    manaCost: cost,
    colors,
    subtypes: name.startsWith('Whelp') ? ['Dragon'] : ['Bear'],
    power: 2,
    toughness: 2,
  } as unknown as CardInput);

const castsFrom = (spellCard: ReturnType<typeof parseCard>, land: number, reducers: CardInput[]): boolean => {
  const state = scenario({
    active: 0,
    battlefield: [
      ...lands(MOUNTAIN, land).map((c) => ({ card: c, controller: 0 as PlayerId })),
      ...reducers.map((c) => ({ card: parseCard(c), controller: 0 as PlayerId })),
    ],
    hands: [[spellCard], []],
  }).state;
  return legalActions(state).some((a) => a.type === 'castSpell');
};

describe('static spell-class cost reductions by subtype and by color (CR 601.2f)', () => {
  const lord = reducer('artifact', 'Dragon Lord', { amount: 1, cardType: null, subtype: 'Dragon' });
  const medallion = reducer('artifact', 'Ruby Medallion', { amount: 1, cardType: null, color: 'R' });
  const melee = reducer('enchantment', 'Arcane Hum', { amount: 2, cardTypes: ['instant', 'sorcery'] });

  it('prints the Oracle lines', () => {
    expect(renderOracleText(parseCard(lord))).toContain('Dragon spells you cast cost {1} less to cast.');
    expect(renderOracleText(parseCard(medallion))).toContain('Red spells you cast cost {1} less to cast.');
  });

  it('a Dragon lord cheapens a Dragon spell and not a Bear', () => {
    const whelp = dragon('Whelp', { generic: 2 }, []);
    const cub = dragon('Cub', { generic: 2 }, []);
    expect(castsFrom(whelp, 1, [])).toBe(false);
    expect(castsFrom(whelp, 1, [lord])).toBe(true);
    expect(castsFrom(cub, 1, [lord])).toBe(false);
  });

  it('a red Medallion cheapens red spells only', () => {
    const red = dragon('Red Thing', { generic: 1, R: 1 }, ['R']);
    const green = dragon('Green Thing', { generic: 1, G: 1 }, ['G']);
    expect(castsFrom(red, 1, [])).toBe(false);
    expect(castsFrom(red, 1, [medallion])).toBe(true);
    expect(castsFrom(green, 1, [medallion])).toBe(false);
  });

  it('an enchantment may carry the reduction', () => {
    const bolt = parseCard(spell('Bolt', 2, { amount: 1, condition: { kind: 'creatureDiedThisTurn' } }));
    expect(castsFrom(bolt, 0, [melee])).toBe(true);
  });

  it('prints the ability word before a self reduction', () => {
    const card = spell('Stoic Rebuttal', 3, {
      amount: 1,
      abilityWord: 'Metalcraft',
      condition: { kind: 'creatureDiedThisTurn' },
    });
    expect(renderOracleText(parseCard(card))).toContain(
      'Metalcraft — This spell costs {1} less to cast if a creature died this turn.',
    );
  });
});

describe('listed filters and all-players reductions (CR 601.2f)', () => {
  const casts = (spellCard: ReturnType<typeof parseCard>, reducers: CardInput[], hand: 0 | 1): boolean => {
    const state = scenario({
      active: hand,
      battlefield: [
        ...lands(MOUNTAIN, 1).map((c) => ({ card: c, controller: hand })),
        ...reducers.map((c) => ({ card: parseCard(c), controller: (hand === 0 ? 1 : 0) as PlayerId })),
      ],
      hands: hand === 0 ? [[spellCard], []] : [[], [spellCard]],
    }).state;
    return legalActions(state).some((a) => a.type === 'castSpell');
  };
  const banneret = reducer('artifact', 'Shared Banner', {
    amount: 1,
    cardType: null,
    subtypes: ['Merfolk', 'Wizard'],
  });
  const familiar = reducer('artifact', 'Twin Color Familiar', {
    amount: 1,
    cardType: null,
    colors: ['U', 'R'],
  });
  const melee = reducer('enchantment', 'Open Melee', {
    amount: 2,
    cardTypes: ['instant', 'sorcery'],
    whose: 'each',
  });

  it('prints the three printed forms', () => {
    expect(renderOracleText(parseCard(banneret))).toContain(
      'Merfolk spells and Wizard spells you cast cost {1} less to cast.',
    );
    expect(
      renderOracleText(
        parseCard(
          reducer('artifact', 'Aura Rider', {
            amount: 1,
            cardType: null,
            subtypes: ['Aura', 'Equipment'],
            printedSharedNoun: true,
          }),
        ),
      ),
    ).toContain('Aura and Equipment spells you cast cost {1} less to cast.');
    expect(renderOracleText(parseCard(familiar))).toContain(
      'Blue spells and red spells you cast cost {1} less to cast.',
    );
    expect(renderOracleText(parseCard(melee))).toContain('Instant and sorcery spells cost {2} less to cast.');
  });

  it('either listed subtype qualifies, a third does not', () => {
    const wizard = (name: string, subtype: string) =>
      parseCard({
        kind: 'creature',
        id: `tst-${name.toLowerCase()}`,
        name,
        rarity: 'common',
        set: { code: 'TST', collectorNumber: 17 },
        manaCost: { generic: 2 },
        colors: [],
        subtypes: [subtype],
        power: 1,
        toughness: 1,
      } as unknown as CardInput);
    expect(castsFrom(wizard('Mage', 'Wizard'), 1, [banneret])).toBe(true);
    expect(castsFrom(wizard('Fish', 'Merfolk'), 1, [banneret])).toBe(true);
    expect(castsFrom(wizard('Pup', 'Dog'), 1, [banneret])).toBe(false);
  });

  it('a listed color qualifies only when the spell has one of them', () => {
    const red = dragon('Red Thing', { generic: 1, R: 1 }, ['R']);
    const redOrGreen = reducer('artifact', 'Red Green Familiar', {
      amount: 1,
      cardType: null,
      colors: ['R', 'G'],
    });
    const blueOrGreen = reducer('artifact', 'Blue Green Familiar', {
      amount: 1,
      cardType: null,
      colors: ['U', 'G'],
    });
    expect(castsFrom(red, 1, [])).toBe(false);
    expect(castsFrom(red, 1, [redOrGreen])).toBe(true);
    expect(castsFrom(red, 1, [blueOrGreen])).toBe(false);
  });

  it('an all-players reduction helps the opponent of its controller', () => {
    const bolt = parseCard(spell('Bolt', 3, { amount: 1, condition: { kind: 'creatureDiedThisTurn' } }));
    expect(casts(bolt, [], 0)).toBe(false);
    expect(casts(bolt, [melee], 0)).toBe(true);
    expect(
      casts(bolt, [reducer('enchantment', 'Own Melee', { amount: 2, cardTypes: ['instant', 'sorcery'] })], 0),
    ).toBe(false);
  });
});

describe('Danitha Capashen discounts a cast Aura (CR 601.2f)', () => {
  const danitha = parseCard({
    kind: 'creature',
    id: 'tst-danitha',
    name: 'Danitha Capashen',
    rarity: 'rare',
    set: { code: 'TST', collectorNumber: 18 },
    manaCost: { generic: 2, W: 1 },
    colors: ['W'],
    subtypes: ['Human', 'Knight'],
    power: 2,
    toughness: 2,
    costReduction: { amount: 1, cardType: null, subtypes: ['Aura', 'Equipment'], printedSharedNoun: true },
  } as unknown as CardInput);
  const glow = parseCard({
    kind: 'enchantment',
    id: 'tst-glow',
    name: 'Soft Glow',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 19 },
    manaCost: { generic: 2, W: 1 },
    colors: ['W'],
    subtypes: ['Aura'],
    aura: { enchant: 'creature', modifications: [{ kind: 'statBonus', power: 1, toughness: 1 }] },
    abilities: [],
  } as unknown as CardInput);
  const castableAura = (withDanitha: boolean, plains: number): boolean => {
    const state = scenario({
      active: 0,
      battlefield: [
        ...lands(PLAINS, plains).map((c) => ({ card: c, controller: 0 as PlayerId })),
        { card: creature('Bear', 2, 2), controller: 0 },
        ...(withDanitha ? [{ card: danitha, controller: 0 as PlayerId }] : []),
      ],
      hands: [[glow], []],
    }).state;
    return legalActions(state).some((a) => a.type === 'castSpell');
  };

  it('a {2}{W} Aura is castable with exactly two lands only while Danitha is in play', () => {
    expect(castableAura(false, 2)).toBe(false);
    expect(castableAura(true, 2)).toBe(true);
    expect(castableAura(true, 1)).toBe(false);
  });
});
