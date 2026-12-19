import { describe, expect, it } from 'vitest';
import {
  AbilitySchema,
  mana,
  ModelAbilitySchema,
  parseCard,
  renderOracleText,
  safeParseCard,
} from '@mtg/dsl';

const cycling = {
  kind: 'activated',
  activationZone: 'hand',
  cost: { mana: mana({ generic: 1, U: 1 }), discardSelf: true },
  effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
};
const shell = {
  kind: 'instant',
  id: 'tst-cycling',
  name: 'Cycling Study',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 1 },
  colors: ['U'],
  manaCost: { U: 1 },
  effects: [{ kind: 'gainLife', amount: 3, target: { kind: 'noTarget' } }],
  abilities: [cycling],
};

describe('closed cycling DSL', () => {
  it.each(['instant', 'sorcery'])(
    'prints %s spell text before cycling and keeps models unchanged',
    (kind) => {
      const card = parseCard({ ...shell, kind });
      expect(renderOracleText(card)).toBe(
        'You gain 3 life.\nCycling {1}{U} ({1}{U}, Discard this card: Draw a card.)',
      );
      expect(ModelAbilitySchema.safeParse(card.abilities[0]).success).toBe(false);
    },
  );

  it('does not open ordinary battlefield or triggered abilities on spells', () => {
    for (const ability of [
      { ...cycling, activationZone: undefined, cost: { mana: { U: 1 } } },
      { kind: 'triggered', condition: 'youCastSpell', effects: cycling.effects },
    ]) {
      const result = safeParseCard({ ...shell, abilities: [ability] });
      expect(result.ok).toBe(false);
      if (!result.ok)
        expect(result.violations).toContainEqual(
          expect.objectContaining({ code: 'ABILITY_ILLEGAL_ON_CARD_TYPE' }),
        );
    }
  });

  it.each(['instant', 'sorcery'])('places a supported graveyard activation on a %s by zone', (kind) => {
    const ability = {
      kind: 'activated',
      activationZone: 'graveyard',
      cost: { mana: { U: 1 }, exileSelf: true },
      effects: [{ kind: 'drawCards', count: 2, target: { kind: 'noTarget' } }],
    };
    const card = parseCard({ ...shell, kind, abilities: [ability] });
    expect(renderOracleText(card)).toBe(
      'You gain 3 life.\n{U}, Exile this card from your graveyard: Draw two cards.',
    );
    for (const activationZone of [undefined, 'library', 'exile', 'stack', 'command'])
      expect(safeParseCard({ ...shell, kind, abilities: [{ ...ability, activationZone }] }).ok).toBe(false);
    expect(
      safeParseCard({ ...shell, kind, abilities: [{ ...ability, cost: { mana: { U: 1 }, tapSelf: true } }] })
        .ok,
    ).toBe(false);
    const returns = {
      ...ability,
      cost: { mana: { U: 1 } },
      effects: [{ kind: 'returnSourceFromGraveyard', destination: 'hand' }],
    };
    expect(safeParseCard({ ...shell, kind, abilities: [returns] }).ok).toBe(true);
    expect(
      safeParseCard({
        ...shell,
        kind,
        abilities: [
          { ...returns, effects: [{ kind: 'returnSourceFromGraveyard', destination: 'battlefieldTapped' }] },
        ],
      }).ok,
    ).toBe(false);
  });

  it('refuses every noncycling hand-zone or discard-source envelope', () => {
    const base = AbilitySchema.parse(cycling);
    if (base.kind !== 'activated') throw new Error('expected an activation');
    for (const changed of [
      { ...base, effects: [{ kind: 'drawCards', count: 2, target: { kind: 'noTarget' } }] },
      { ...base, effects: [{ kind: 'drawCards', count: 1, target: { kind: 'targetPlayer' } }] },
      { ...base, activateOnlyAsSorcery: true },
      { ...base, cost: { ...base.cost, tapSelf: true } },
      { ...base, cost: { ...base.cost, discard: 1 } },
      { ...base, cost: { ...base.cost, exileSelf: true } },
      { ...base, cost: { ...base.cost, mana: mana({ hasX: true }) } },
      { ...base, activationZone: undefined },
      { ...base, activationZone: 'graveyard' },
      { ...base, cost: { ...base.cost, discardSelf: undefined } },
    ])
      expect(safeParseCard({ ...shell, abilities: [changed] }).ok).toBe(false);
  });
});

describe('closed typecycling DSL', () => {
  const search = (filter: object, extra: object = {}) => ({
    kind: 'searchLibrary',
    filter,
    destination: 'hand',
    reveal: true,
    ...extra,
  });
  const typecycling = (effect: object, cost: object = { mana: mana({ generic: 1 }), discardSelf: true }) => ({
    kind: 'activated',
    activationZone: 'hand',
    cost,
    effects: [effect],
  });
  const withAbility = (ability: object) => ({ ...shell, abilities: [ability] });

  it.each([
    ['Plainscycling', { subtypes: ['Plains'] }, 'a Plains card'],
    ['Islandcycling', { subtypes: ['Island'] }, 'an Island card'],
    ['Swampcycling', { subtypes: ['Swamp'] }, 'a Swamp card'],
    ['Mountaincycling', { subtypes: ['Mountain'] }, 'a Mountain card'],
    ['Forestcycling', { subtypes: ['Forest'] }, 'a Forest card'],
    ['Basic landcycling', { cardTypes: ['land'], supertypes: ['basic'] }, 'a basic land card'],
  ])('prints %s with its reminder', (word, filter, phrase) => {
    const card = parseCard(withAbility(typecycling(search(filter))));
    expect(renderOracleText(card)).toBe(
      `You gain 3 life.\n${word} {1} ({1}, Discard this card: Search your library for ${phrase}, reveal it, put it into your hand, then shuffle.)`,
    );
  });

  it.each([
    ['a land type no typecycling word names', search({ subtypes: ['Gate'] })],
    ['an unrevealed search', search({ subtypes: ['Plains'] }, { reveal: undefined })],
    ['a search to the battlefield', search({ subtypes: ['Plains'] }, { destination: 'battlefield' })],
    ['a search for two cards', search({ subtypes: ['Plains'] }, { count: 2 })],
    ['a nonbasic land search', search({ cardTypes: ['land'] })],
  ])('refuses a hand activation with %s', (_label, effect) => {
    const result = safeParseCard(withAbility(typecycling(effect)));
    expect(result.ok).toBe(false);
    if (!result.ok)
      expect(result.violations).toContainEqual(
        expect.objectContaining({ code: 'ABILITY_ILLEGAL_ON_CARD_TYPE' }),
      );
  });

  it('refuses a typecycling search followed by another effect', () => {
    const ability = typecycling(search({ subtypes: ['Plains'] }));
    const extra = { kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } };
    expect(safeParseCard(withAbility({ ...ability, effects: [...ability.effects, extra] })).ok).toBe(false);
  });

  it('refuses a typecycling cost that taps, sacrifices or pays X', () => {
    for (const cost of [
      { mana: mana({ generic: 1 }), discardSelf: true, tapSelf: true },
      { mana: mana({ generic: 1 }), discardSelf: true, sacrificeSelf: true },
      { mana: mana({ hasX: true }), discardSelf: true },
    ])
      expect(safeParseCard(withAbility(typecycling(search({ subtypes: ['Plains'] }), cost))).ok).toBe(false);
  });
});
