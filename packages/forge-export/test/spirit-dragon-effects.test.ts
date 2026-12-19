import { describe, expect, it } from 'vitest';
import { parseCard, safeParseCard } from '@mtg/dsl';
import { transpileCard, transpileEffect } from '@mtg/forge-export';

function spiritDragon() {
  return {
    kind: 'planeswalker',
    id: 'tst-spirit-dragon',
    name: 'Ugin, the Spirit Dragon',
    rarity: 'mythic',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { generic: 8 },
    colors: [],
    supertypes: ['legendary'],
    subtypes: ['Ugin'],
    startingLoyalty: 7,
    abilities: [
      {
        kind: 'activated',
        loyaltyCost: 2,
        cost: { mana: {} },
        effects: [{ kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' } }],
      },
      {
        kind: 'activated',
        loyaltyCost: { kind: 'removeChosenX' },
        cost: { mana: {} },
        effects: [{ kind: 'exileColoredPermanentsManaValueChosenX' }],
      },
      {
        kind: 'activated',
        loyaltyCost: -10,
        cost: { mana: {} },
        effects: [
          { kind: 'gainLife', amount: 7, target: { kind: 'noTarget' } },
          { kind: 'drawCards', count: 7, target: { kind: 'noTarget' } },
          { kind: 'chooseUpToSevenPermanentsFromHand' },
        ],
      },
    ],
  };
}

describe('Spirit Dragon closed effect exports', () => {
  it('exports the complete loyalty graph without replacing chosen-X payment with mana', () => {
    const result = transpileCard(parseCard(spiritDragon()));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const text = result.script.text;
    const abilities = text.split('\n').filter((line) => line.startsWith('A:'));
    expect(abilities).toHaveLength(3);
    expect(abilities[1]).toContain('AB$ ChangeZoneAll | Cost$ SubCounter<X/LOYALTY>');
    expect(abilities[1]).toContain('ChangeType$ Permanent.nonColorless+cmcLEX');
    expect(abilities[2]).toContain('AB$ GainLife | Cost$ SubCounter<10/LOYALTY>');
    expect(abilities[2]).toContain('LifeAmount$ 7');
    expect(text).toContain('DB$ Draw | Defined$ You | NumCards$ 7');
    expect(text).toContain(
      'DB$ ChangeZone | Origin$ Hand | Destination$ Battlefield | ChangeType$ Permanent | ChangeNum$ 7',
    );
    expect(text.split('\n').filter((line) => line === 'SVar:X:Count$xPaid')).toHaveLength(1);
  });

  it('keeps adjacent altered ultimate amounts and payments outside the closed contract', () => {
    for (const [loyaltyCost, life, cards] of [
      [-9, 7, 7],
      [-10, 6, 7],
      [-10, 7, 6],
    ]) {
      const card = spiritDragon();
      card.abilities[2] = {
        kind: 'activated',
        loyaltyCost: loyaltyCost!,
        cost: { mana: {} },
        effects: [
          { kind: 'gainLife', amount: life!, target: { kind: 'noTarget' } },
          { kind: 'drawCards', count: cards!, target: { kind: 'noTarget' } },
          { kind: 'chooseUpToSevenPermanentsFromHand' },
        ],
      };
      expect(safeParseCard(card).ok).toBe(false);
    }
  });

  it('preserves the all-controller colored permanent sweep and paid-X binding', () => {
    const result = transpileEffect(
      { kind: 'exileColoredPermanentsManaValueChosenX' },
      'tst-spirit-dragon',
      'abilities[1].effects[0]',
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.ability.api).toBe('ChangeZoneAll');
    expect(result.value.supportingLines).toEqual(['SVar:X:Count$xPaid']);
    expect(result.value.ability.params).toEqual([
      ['UseAllOriginZones', 'True'],
      ['ChangeType', 'Permanent.nonColorless+cmcLEX'],
      ['Origin', 'Battlefield'],
      ['Destination', 'Exile'],
    ]);
  });

  it('preserves the optional hand-to-battlefield selection without a target or owner widening', () => {
    const result = transpileEffect(
      { kind: 'chooseUpToSevenPermanentsFromHand' },
      'tst-spirit-dragon',
      'abilities[2].effects[2]',
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.ability.api).toBe('ChangeZone');
    expect(result.value.ability.params).toEqual([
      ['Origin', 'Hand'],
      ['Destination', 'Battlefield'],
      ['ChangeType', 'Permanent'],
      ['ChangeNum', '7'],
    ]);
  });
});
