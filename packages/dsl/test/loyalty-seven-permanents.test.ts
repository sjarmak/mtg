import { describe, expect, it } from 'vitest';
import { CardEffectSchema, ModelEffectSchema, parseCard, safeParseCard } from '../src';

const gain = { kind: 'gainLife', amount: 7, target: { kind: 'noTarget' } };
const draw = { kind: 'drawCards', count: 7, target: { kind: 'noTarget' } };
const put = { kind: 'chooseUpToSevenPermanentsFromHand' };
const ultimate = {
  kind: 'activated',
  loyaltyCost: -10,
  cost: { mana: {} },
  effects: [gain, draw, put],
};
const shell = {
  kind: 'planeswalker',
  id: 'seven-permanent-witness',
  name: 'Seven Permanent Witness',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 1 },
  manaCost: { generic: 8 },
  startingLoyalty: 7,
};
const accepts = (ability: unknown) => safeParseCard({ ...shell, abilities: [ability] }).ok;

describe('the exact seven-permanent loyalty envelope', () => {
  it('accepts only the complete fixed minus-ten activation without widening the draw limit', () => {
    expect(accepts(ultimate)).toBe(true);
    const ordinary = { ...ultimate, effects: [{ ...draw, count: 6 }] };
    expect(accepts(ordinary)).toBe(true);
    expect(accepts({ ...ordinary, effects: [draw] })).toBe(false);
    for (const ability of [
      { ...ultimate, loyaltyCost: -9 },
      { ...ultimate, cost: { mana: { generic: 1 } } },
      { ...ultimate, cost: { mana: {}, tapSelf: true } },
      { ...ultimate, activateOnlyAsSorcery: true },
      { ...ultimate, effects: [draw, gain, put] },
      { ...ultimate, effects: [gain, draw, put, { kind: 'scry', count: 1 }] },
      { ...ultimate, effects: [{ ...gain, amount: 6 }, draw, put] },
      { ...ultimate, effects: [gain, { ...draw, count: 6 }, put] },
      { ...ultimate, effects: [gain, { ...draw, players: 'eachPlayer' }, put] },
      { ...ultimate, effects: [gain, { ...draw, target: { kind: 'targetPlayer' } }, put] },
      { ...ultimate, effects: [gain, draw, { ...put, count: 7 }] },
      { ...ultimate, effects: [put] },
    ])
      expect(accepts(ability), JSON.stringify(ability)).toBe(false);
  });

  it('keeps ordinary targeted and sweep draw validation unchanged', () => {
    for (const count of [6, 7, 8]) {
      expect(accepts({ ...ultimate, effects: [{ ...draw, count, target: { kind: 'targetPlayer' } }] })).toBe(
        count === 6,
      );
      expect(accepts({ ...ultimate, effects: [{ ...draw, count, players: 'eachPlayer' }] })).toBe(count <= 7);
    }
  });

  it('rejects detached spell, triggered, and granted placements and keeps model schemas unchanged', () => {
    const spell = {
      kind: 'sorcery',
      id: 'seven-spell',
      name: 'Seven Spell',
      rarity: 'rare',
      set: { code: 'TST', collectorNumber: 2 },
      manaCost: {},
      effects: [put],
    };
    expect(safeParseCard(spell).ok).toBe(false);
    expect(accepts({ kind: 'triggered', condition: 'selfEnters', effects: [put] })).toBe(false);
    const creature = {
      kind: 'creature',
      id: 'seven-creature',
      name: 'Seven Creature',
      rarity: 'rare',
      set: { code: 'TST', collectorNumber: 3 },
      manaCost: {},
      power: 2,
      toughness: 2,
      abilities: [{ kind: 'activated', cost: { mana: {} }, effects: [put] }],
    };
    expect(safeParseCard(creature).ok).toBe(false);
    expect(
      safeParseCard({
        ...creature,
        abilities: [
          {
            kind: 'static',
            scope: 'self',
            modification: { kind: 'grantActivatedAbility', ability: ultimate },
          },
        ],
      }).ok,
    ).toBe(false);
    for (const kind of ['chooseUpToSevenPermanentsFromHand', 'exileColoredPermanentsManaValueChosenX']) {
      expect(CardEffectSchema.safeParse({ kind }).success).toBe(true);
      expect(CardEffectSchema.safeParse({ kind, count: 7 }).success).toBe(false);
      expect(ModelEffectSchema.safeParse({ kind }).success).toBe(false);
    }
    expect(parseCard({ ...shell, abilities: [ultimate] }).kind).toBe('planeswalker');
  });
});
