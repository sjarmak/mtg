import { describe, expect, it } from 'vitest';
import type { Card, CardInput } from '../src/index';
import { AmountSchema, canonicalJson, ModelEffectSchema, renderOracleText, validateCard } from '../src/index';
import { z } from 'zod';
import { parseCard } from '../src/parse';

const spell = (name: string, kind: 'instant' | 'sorcery', effects: readonly unknown[]): CardInput =>
  ({
    kind,
    id: name.toLowerCase().replaceAll(' ', '-'),
    name,
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { generic: 1, W: 1 },
    colors: ['W'],
    effects: [...effects],
  }) as unknown as CardInput;

const VALUE = { kind: 'thatPermanentManaValue' } as const;
const destroy = (target: unknown) => ({ kind: 'destroyPermanent', target });
const gain = { kind: 'gainLife', amount: VALUE, target: { kind: 'noTarget' } } as const;

describe('the exact mana-value life-gain sentences', () => {
  it.each([
    ['Divine Offering', { kind: 'targetPermanent', filter: { cardTypes: ['artifact'] } }, 'artifact'],
    ['Serene Offering', { kind: 'targetPermanent', filter: { cardTypes: ['enchantment'] } }, 'enchantment'],
    ['Terashis Grasp', { kind: 'targetArtifactOrEnchantment' }, 'artifact or enchantment'],
  ])('%s validates and renders', (name, target, noun) => {
    const card = parseCard(spell(name, 'instant', [destroy(target), gain]));
    expect(validateCard(card)).toEqual([]);
    expect(renderOracleText(card)).toBe(`Destroy target ${noun}. You gain life equal to its mana value.`);
  });

  it('admits the amount only to the engine-facing schema', () => {
    expect(AmountSchema.parse(VALUE)).toEqual(VALUE);
    expect(canonicalJson(z.toJSONSchema(ModelEffectSchema, { io: 'output' }))).not.toContain(
      'thatPermanentManaValue',
    );
  });
});

describe('a linked mana value with no single artifact or enchantment behind it', () => {
  const violations = (effects: readonly unknown[]) =>
    validateCard(spell('Probe', 'instant', effects) as unknown as Card);

  it('refuses a first-clause use', () => {
    expect(violations([gain])).toContainEqual(
      expect.objectContaining({
        code: 'ILLEGAL_REFERENT_AMOUNT',
        path: 'effects[0].amount.kind',
        message: expect.stringContaining('no effect before this one chooses an artifact or enchantment'),
      }),
    );
  });

  it.each([
    ['a creature', { kind: 'targetCreature' }],
    ['any permanent', { kind: 'targetPermanent' }],
    ['a land', { kind: 'targetPermanent', filter: { cardTypes: ['land'] } }],
    ['an artifact or a land', { kind: 'targetPermanent', filter: { cardTypes: ['artifact', 'land'] } }],
    ['a planeswalker or opponent permanent', { kind: 'targetPermanentOpponentControls' }],
  ])('refuses a chooser that names %s', (_label, target) => {
    expect(violations([destroy(target), gain])).toContainEqual(
      expect.objectContaining({
        code: 'ILLEGAL_REFERENT_AMOUNT',
        message: expect.stringContaining('no effect before this one chooses an artifact or enchantment'),
      }),
    );
  });

  it('refuses two earlier artifact-or-enchantment choices rather than guessing the nearest', () => {
    expect(
      violations([
        destroy({ kind: 'targetArtifactOrEnchantment' }),
        destroy({ kind: 'targetArtifactOrEnchantment' }),
        gain,
      ]),
    ).toContainEqual(
      expect.objectContaining({
        code: 'ILLEGAL_REFERENT_AMOUNT',
        message: expect.stringContaining('2 earlier effects each choose an artifact or enchantment'),
      }),
    );
  });

  it('refuses the amount in any field other than a gainLife amount', () => {
    const first = destroy({ kind: 'targetArtifactOrEnchantment' });
    expect(
      violations([first, { kind: 'drawCards', count: VALUE, target: { kind: 'noTarget' } }]),
    ).toContainEqual(
      expect.objectContaining({ code: 'ILLEGAL_REFERENT_AMOUNT', path: 'effects[1].count.kind' }),
    );
    expect(
      violations([first, { kind: 'dealDamage', amount: VALUE, target: { kind: 'targetPlayer' } }]),
    ).toContainEqual(
      expect.objectContaining({ code: 'ILLEGAL_REFERENT_AMOUNT', path: 'effects[1].amount.kind' }),
    );
  });

  it('keeps the creature referent amounts creature-only', () => {
    const power = { kind: 'gainLife', amount: { kind: 'thatCreaturePower' }, target: { kind: 'noTarget' } };
    expect(violations([destroy({ kind: 'targetArtifactOrEnchantment' }), power])).toContainEqual(
      expect.objectContaining({ code: 'ILLEGAL_REFERENT_AMOUNT' }),
    );
  });

  it('refuses a mana value read after an earlier effect other than the removal', () => {
    const first = destroy({ kind: 'targetArtifactOrEnchantment' });
    expect(
      violations([{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }, first, gain]),
    ).toContainEqual(
      expect.objectContaining({
        code: 'ILLEGAL_REFERENT_AMOUNT',
        message: expect.stringContaining('directly follows the exile or destroy'),
      }),
    );
    expect(
      violations([{ kind: 'returnToHand', target: { kind: 'targetArtifactOrEnchantment' } }, gain]),
    ).toContainEqual(expect.objectContaining({ code: 'ILLEGAL_REFERENT_AMOUNT' }));
  });
});
