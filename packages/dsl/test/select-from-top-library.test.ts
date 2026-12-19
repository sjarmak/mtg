import { describe, expect, it } from 'vitest';
import { CardEffectSchema, parseCard, renderEffect, renderOracleText, validateCard } from '@mtg/dsl';

const legacy = {
  kind: 'selectFromTopLibrary',
  count: 3,
  filter: { cardTypes: ['instant', 'sorcery'] },
  optional: true,
  reveal: true,
  destination: 'hand',
  rest: 'bottom',
} as const;

function card(effect: object) {
  return parseCard({
    kind: 'sorcery',
    id: 'source',
    name: 'Source',
    set: { code: 'TST', collectorNumber: 1 },
    rarity: 'common',
    manaCost: { generic: 1, U: 1 },
    colors: ['U'],
    effects: [effect],
  });
}

describe('selectFromTopLibrary count range', () => {
  it.each([1, 2, 3, 4, 5, 6])('validates a bottom-rest selection from the top %i cards', (count) => {
    expect(validateCard(card({ ...legacy, count }))).toEqual([]);
  });

  it.each([0, 8, -1, 2.5])('rejects count %s at the schema', (count) => {
    expect(CardEffectSchema.safeParse({ ...legacy, count }).success).toBe(false);
  });

  it('admits count 7 at the schema but refuses it semantically outside the subtype-union profile', () => {
    expect(CardEffectSchema.safeParse({ ...legacy, count: 7 }).success).toBe(true);
    expect(() => validateCard(card({ ...legacy, count: 7 }))).toThrow(/EFFECT_CONDITION_INVALID/);
  });

  it('keeps the five-card creature-or-land graveyard profile atomic to Grisly Salvage', () => {
    const grisly = {
      ...legacy,
      count: 5,
      filter: { cardTypes: ['creature', 'land'] },
      rest: 'graveyard',
      revealAll: true,
      grislySalvageProfile: true,
    };
    expect(validateCard(card(grisly))).toEqual([]);
    for (const broken of [
      { ...grisly, count: 4 },
      { ...grisly, count: 6 },
      { ...grisly, filter: { cardTypes: ['creature'] } },
      { ...grisly, revealAll: undefined },
    ]) {
      expect(() => validateCard(card(broken))).toThrow(/EFFECT_CONDITION_INVALID/);
    }
  });

  it.each([
    { ...legacy, rest: 'graveyard' },
    { ...legacy, count: 5, rest: 'graveyard' },
    { ...legacy, revealAll: true },
    { ...legacy, count: 1, grislySalvageProfile: true },
  ])('refuses a non-bottom or half-profile selection %j', (effect) => {
    expect(() => validateCard(card(effect))).toThrow(/EFFECT_CONDITION_INVALID/);
  });

  it.each([
    [4, ['enchantment', 'land'], undefined],
    [4, ['creature', 'enchantment'], undefined],
    [4, ['artifact', 'enchantment'], undefined],
    [6, undefined, ['creature', 'land']],
  ] as const)(
    'validates a random-bottom selection of %i cards for %j excluding %j',
    (count, cardTypes, excludeCardTypes) => {
      const filter = cardTypes === undefined ? { excludeCardTypes } : { cardTypes };
      expect(validateCard(card({ ...legacy, count, filter, rest: 'randomBottom' }))).toEqual([]);
    },
  );

  it.each([
    { ...legacy, rest: 'randomBottom', count: 0 },
    { ...legacy, rest: 'randomBottom', count: 7 },
    { ...legacy, rest: 'randomBottom', revealAll: true },
    { ...legacy, rest: 'randomBottom', grislySalvageProfile: true },
    {
      ...legacy,
      rest: 'randomBottom',
      count: 5,
      filter: { cardTypes: ['creature', 'land'] },
      revealAll: true,
      grislySalvageProfile: true,
    },
  ])('refuses a random-bottom selection outside its profile %j', (effect) => {
    expect(() => validateCard(card(effect))).toThrow();
  });

  const revealed = {
    ...legacy,
    count: 5,
    filter: { cardTypes: ['creature', 'enchantment'] },
    revealAll: true,
    rest: 'graveyard',
  };

  it.each([1, 2, 3, 4, 5, 6])('validates a revealed graveyard selection of %i cards', (count) => {
    expect(validateCard(card({ ...revealed, count }))).toEqual([]);
  });

  it.each([
    ['creature or enchantment', { cardTypes: ['creature', 'enchantment'] }],
    ['creature or land', { cardTypes: ['creature', 'land'] }],
    ['noncreature', { excludeCardTypes: ['creature'] }],
  ])('validates the revealed graveyard profile for %s without the Grisly marker', (_label, filter) => {
    expect(validateCard(card({ ...revealed, filter }))).toEqual([]);
  });

  it.each([
    { ...revealed, count: 0 },
    { ...revealed, count: 7 },
    { ...revealed, revealAll: undefined },
    { ...revealed, rest: 'bottom' },
    { ...revealed, rest: 'randomBottom' },
    { ...revealed, grislySalvageProfile: true },
    { ...revealed, grislySalvageProfile: true, filter: { cardTypes: ['creature', 'land'] }, count: 4 },
  ])('refuses a revealed graveyard selection outside its profile %j', (effect) => {
    expect(() => validateCard(card(effect))).toThrow(/EFFECT_CONDITION_INVALID|invalid/);
  });
});

describe('selectFromTopLibrary printed sentence', () => {
  const rendered = (effect: object) => {
    const text = renderOracleText(card(effect));
    return text;
  };
  it.each([
    [3, { cardTypes: ['instant', 'sorcery'] }, 'three cards', 'an instant or sorcery card'],
    [3, { cardTypes: ['creature', 'land'] }, 'three cards', 'a creature or land card'],
    [3, { cardTypes: ['artifact'] }, 'three cards', 'an artifact card'],
    [
      3,
      { cardTypes: ['artifact', 'creature', 'land'] },
      'three cards',
      'an artifact, creature, or land card',
    ],
    [4, { cardTypes: ['creature', 'land'] }, 'four cards', 'a creature or land card'],
    [
      5,
      { anyOf: [{ subtypes: ['Dinosaur'] }, { cardTypes: ['land'] }] },
      'five cards',
      'a Dinosaur or land card',
    ],
    [5, { subtypes: ['Dinosaur'], cardTypes: ['land'] }, 'five cards', 'a Dinosaur land card'],
    [6, { cardTypes: ['creature'] }, 'six cards', 'a creature card'],
    [
      3,
      { cardTypes: ['artifact', 'creature', 'enchantment', 'land', 'planeswalker', 'battle'] },
      'three cards',
      'a permanent card',
    ],
    [
      3,
      { cardTypes: ['battle', 'planeswalker', 'land', 'enchantment', 'creature', 'artifact'] },
      'three cards',
      'a permanent card',
    ],
    [
      3,
      { cardTypes: ['artifact', 'creature', 'enchantment', 'land', 'planeswalker'] },
      'three cards',
      'an artifact, creature, enchantment, land, or planeswalker card',
    ],
    [2, { cardTypes: ['artifact'] }, 'two cards', 'an artifact card'],
  ])('prints count %i with filter %j', (count, filter, cards, phrase) => {
    expect(rendered({ ...legacy, count, filter })).toBe(
      `Look at the top ${cards} of your library. You may reveal ${phrase} from among them and put it into your hand. Put the rest on the bottom of your library in any order.`,
    );
  });

  it.each([
    [4, { cardTypes: ['enchantment', 'land'] }, 'four cards', 'an enchantment or land card'],
    [4, { cardTypes: ['artifact', 'enchantment'] }, 'four cards', 'an artifact or enchantment card'],
    [4, { cardTypes: ['creature', 'enchantment'] }, 'four cards', 'a creature or enchantment card'],
    [6, { excludeCardTypes: ['creature', 'land'] }, 'six cards', 'a noncreature, nonland card'],
  ])('prints a random-order rest for count %i with filter %j', (count, filter, cards, phrase) => {
    expect(rendered({ ...legacy, count, filter, rest: 'randomBottom' })).toBe(
      `Look at the top ${cards} of your library. You may reveal ${phrase} from among them and put it into your hand. Put the rest on the bottom of your library in a random order.`,
    );
  });

  it.each([
    [5, { cardTypes: ['creature', 'enchantment'] }, 'five cards', 'a creature or enchantment card'],
    [4, { cardTypes: ['artifact'] }, 'four cards', 'an artifact card'],
    [6, { excludeCardTypes: ['creature', 'land'] }, 'six cards', 'a noncreature, nonland card'],
  ])('prints a revealed graveyard-rest selection of %i with filter %j', (count, filter, cards, phrase) => {
    const effect = CardEffectSchema.parse({
      ...legacy,
      count,
      filter,
      rest: 'graveyard',
      revealAll: true,
    });
    expect(renderEffect(effect, 'Probe')).toBe(
      `Reveal the top ${cards} of your library. You may put ${phrase} from among them into your hand. Put the rest into your graveyard.`,
    );
  });

  it('keeps a revealed selection that leaves the rest on the bottom looking at the cards', () => {
    expect(renderEffect(CardEffectSchema.parse({ ...legacy, revealAll: undefined }), 'Probe')).toContain(
      'Look at the top three cards',
    );
  });

  it.each([
    [
      { count: 5, filter: { cardTypes: ['creature'] }, rest: 'randomBottom', ifNoneTaken: 'drawCard' },
      "Look at the top five cards of your library. You may reveal a creature card from among them and put it into your hand. Put the rest on the bottom of your library in a random order. If you didn't put a card into your hand this way, draw a card.",
    ],
    [
      {
        count: 5,
        filter: { cardTypes: ['creature', 'enchantment'] },
        rest: 'randomBottom',
        ifNoneTaken: 'gainFourLife',
      },
      "Look at the top five cards of your library. You may reveal a creature or enchantment card from among them and put it into your hand. Put the rest on the bottom of your library in a random order. If you didn't put a card into your hand this way, you gain 4 life.",
    ],
    [
      { count: 3, filter: { cardTypes: ['creature'] }, rest: 'bottom', ifNoneTaken: 'drawCard' },
      "Look at the top three cards of your library. You may reveal a creature card from among them and put it into your hand. Put the rest on the bottom of your library in any order. If you didn't put a card into your hand this way, draw a card.",
    ],
  ])('appends the fallback sentence for %j', (fields, text) => {
    expect(renderEffect(CardEffectSchema.parse({ ...legacy, ...fields }), 'Probe')).toBe(text);
  });

  it('prints no fallback sentence when the field is absent', () => {
    expect(renderEffect(CardEffectSchema.parse(legacy), 'Probe')).not.toContain("didn't put");
  });

  it.each([
    [
      4,
      'bottom',
      'Look at the top four cards of your library. Put one of them into your hand and the rest on the bottom of your library in any order.',
    ],
    [
      3,
      'bottom',
      'Look at the top three cards of your library. Put one of them into your hand and the rest on the bottom of your library in any order.',
    ],
    [
      4,
      'randomBottom',
      'Look at the top four cards of your library. Put one of them into your hand and the rest on the bottom of your library in a random order.',
    ],
    [1, 'bottom', 'Look at the top card of your library. Put it into your hand.'],
  ])('prints the mandatory unrevealed selection of %i with a %s rest', (count, rest, text) => {
    const effect = CardEffectSchema.parse({
      ...legacy,
      count,
      filter: {},
      optional: false,
      reveal: false,
      rest,
    });
    expect(renderEffect(effect, 'Probe')).toBe(text);
  });

  it('prints a two-card mandatory selection with one other card on the bottom', () => {
    const effect = (extra: object) =>
      CardEffectSchema.parse({ ...legacy, count: 2, filter: {}, optional: false, reveal: false, ...extra });
    expect(renderEffect(effect({ rest: 'bottom' }), 'Probe')).toBe(
      'Look at the top two cards of your library. Put one of them into your hand and the other on the bottom of your library.',
    );
    expect(renderEffect(effect({ rest: 'randomBottom' }), 'Probe')).toBe(
      'Look at the top two cards of your library. Put one of them into your hand and the rest on the bottom of your library in a random order.',
    );
    expect(renderEffect(effect({ rest: 'graveyard' }), 'Probe')).toBe(
      'Look at the top two cards of your library. Put one of them into your hand and the rest into your graveyard.',
    );
  });

  it.each([3, 5, 6])('prints a take-two mandatory selection of %i with the rest on the bottom', (count) => {
    const effect = CardEffectSchema.parse({
      ...legacy,
      count,
      filter: {},
      optional: false,
      reveal: false,
      rest: 'bottom',
      take: 2,
    });
    expect(renderEffect(effect, 'Probe')).toBe(
      `Look at the top ${{ 3: 'three', 5: 'five', 6: 'six' }[count]} cards of your library. Put two of them into your hand and the rest on the bottom of your library in any order.`,
    );
  });

  it.each([4, 5, 6])(
    'prints a take-two mandatory selection of %i with the rest in the graveyard',
    (count) => {
      const effect = CardEffectSchema.parse({
        ...legacy,
        count,
        filter: {},
        optional: false,
        reveal: false,
        rest: 'graveyard',
        take: 2,
      });
      expect(renderEffect(effect, 'Probe')).toBe(
        `Look at the top ${{ 4: 'four', 5: 'five', 6: 'six' }[count]} cards of your library. Put two of them into your hand and the rest into your graveyard.`,
      );
    },
  );

  it('prints a take-two mandatory selection of three with the other card in the graveyard', () => {
    const effect = (rest: string) =>
      CardEffectSchema.parse({
        ...legacy,
        count: 3,
        filter: {},
        optional: false,
        reveal: false,
        rest,
        take: 2,
      });
    expect(renderEffect(effect('graveyard'), 'Probe')).toBe(
      'Look at the top three cards of your library. Put two of them into your hand and the other into your graveyard.',
    );
    expect(renderEffect(effect('bottom'), 'Probe')).toBe(
      'Look at the top three cards of your library. Put two of them into your hand and the rest on the bottom of your library in any order.',
    );
  });

  it('prints the mandatory unrevealed selection with a graveyard rest', () => {
    const effect = CardEffectSchema.parse({
      ...legacy,
      count: 3,
      filter: {},
      optional: false,
      reveal: false,
      rest: 'graveyard',
    });
    expect(renderEffect(effect, 'Probe')).toBe(
      'Look at the top three cards of your library. Put one of them into your hand and the rest into your graveyard.',
    );
  });

  it('keeps the optional revealed profiles printing as before', () => {
    expect(renderEffect(CardEffectSchema.parse(legacy), 'Probe')).toContain(
      'You may reveal an instant or sorcery card',
    );
  });

  it('keeps the Grisly Salvage sentence', () => {
    expect(
      rendered({
        ...legacy,
        count: 5,
        filter: { cardTypes: ['creature', 'land'] },
        rest: 'graveyard',
        revealAll: true,
        grislySalvageProfile: true,
      }),
    ).toBe(
      'Reveal the top five cards of your library. You may put a creature or land card from among them into your hand. Put the rest into your graveyard.',
    );
  });
});

describe('selectFromTopLibrary ifNoneTaken', () => {
  const base = { ...legacy, count: 5, filter: { cardTypes: ['creature'] } };

  it.each([
    ['drawCard', 'bottom'],
    ['drawCard', 'randomBottom'],
    ['gainFourLife', 'bottom'],
    ['gainFourLife', 'randomBottom'],
  ])('admits %s with the %s rest', (ifNoneTaken, rest) => {
    expect(validateCard(card({ ...base, rest, ifNoneTaken }))).toEqual([]);
  });

  it.each([
    { ...base, rest: 'graveyard', revealAll: true, ifNoneTaken: 'drawCard' },
    {
      ...base,
      count: 5,
      filter: { cardTypes: ['creature', 'land'] },
      rest: 'graveyard',
      revealAll: true,
      grislySalvageProfile: true,
      ifNoneTaken: 'gainFourLife',
    },
    { ...base, rest: 'bottom', ifNoneTaken: 'drawTwo' },
    { ...base, rest: 'bottom', ifNoneTaken: 'gainLife' },
  ])('refuses a fallback outside the bottom profiles %j', (effect) => {
    expect(() => validateCard(card(effect))).toThrow();
  });
});

describe('selectFromTopLibrary mandatory unrevealed profile', () => {
  const mandatory = { ...legacy, count: 4, filter: {}, optional: false, reveal: false };

  it.each([1, 2, 3, 4, 5, 6])('admits count %i with either bottom rest', (count) => {
    for (const rest of ['bottom', 'randomBottom', 'graveyard'])
      expect(validateCard(card({ ...mandatory, count, rest }))).toEqual([]);
  });

  it.each([
    { ...mandatory, count: 0 },
    { ...mandatory, count: 7 },
    { ...mandatory, optional: true },
    { ...mandatory, reveal: true },
    { ...mandatory, filter: { cardTypes: ['creature'] } },
    { ...mandatory, rest: 'graveyard', revealAll: true },
    { ...mandatory, rest: 'graveyard', ifNoneTaken: 'drawCard' },
    { ...mandatory, rest: 'graveyard', grislySalvageProfile: true },
    { ...mandatory, rest: 'graveyard', filter: { cardTypes: ['creature'] } },
    { ...mandatory, rest: 'graveyard', count: 7 },
    { ...mandatory, ifNoneTaken: 'drawCard' },
    { ...mandatory, grislySalvageProfile: true },
    { ...legacy, optional: false },
    { ...legacy, reveal: false },
  ])('refuses %j', (effect) => {
    expect(() => validateCard(card(effect))).toThrow();
  });
});

describe('selectFromTopLibrary take of two', () => {
  const stockUp = { ...legacy, count: 5, filter: {}, optional: false, reveal: false, take: 2 };

  it.each([4, 5, 6])('admits the ordered-bottom mandatory profile of %i cards', (count) => {
    expect(validateCard(card({ ...stockUp, count }))).toEqual([]);
  });

  it.each([3, 4, 5, 6])('admits the same profile with a graveyard rest for %i cards', (count) => {
    expect(validateCard(card({ ...stockUp, count, rest: 'graveyard' }))).toEqual([]);
  });

  it.each([
    { ...stockUp, rest: 'graveyard', count: 2 },
    { ...stockUp, rest: 'graveyard', optional: true },
    { ...stockUp, rest: 'graveyard', reveal: true },
    { ...stockUp, rest: 'graveyard', filter: { cardTypes: ['creature'] } },
    { ...stockUp, rest: 'graveyard', revealAll: true },
    { ...stockUp, rest: 'graveyard', ifNoneTaken: 'drawCard' },
    { ...stockUp, rest: 'graveyard', grislySalvageProfile: true },
  ])('refuses the graveyard take of two outside its profile %j', (effect) => {
    expect(() => validateCard(card(effect))).toThrow();
  });

  it.each([
    { ...stockUp, count: 3 },
    { ...stockUp, count: 2 },
    { ...stockUp, count: 1 },
    { ...stockUp, rest: 'randomBottom' },
    { ...stockUp, optional: true },
    { ...stockUp, reveal: true },
    { ...stockUp, filter: { cardTypes: ['creature'] } },
    { ...stockUp, revealAll: true },
    { ...stockUp, ifNoneTaken: 'drawCard' },
    { ...stockUp, grislySalvageProfile: true },
    { ...legacy, take: 2 },
    { ...legacy, rest: 'randomBottom', take: 2 },
  ])('refuses %j', (effect) => {
    expect(() => validateCard(card(effect))).toThrow();
  });

  it.each([1, 3, 0])('refuses take %s at the schema', (take) => {
    expect(CardEffectSchema.safeParse({ ...stockUp, take }).success).toBe(false);
  });
});
