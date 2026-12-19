import { describe, expect, it } from 'vitest';
import type { Card, CardInput } from '../src/index';
import { AmountSchema, canonicalJson, ModelEffectSchema, renderOracleText, validateCard } from '../src/index';
import { z } from 'zod';
import { parseCard } from '../src/parse';

const instant = (name: string, cost: Record<string, number>, effects: readonly unknown[]): CardInput =>
  ({
    kind: 'instant',
    id: name.toLowerCase().replaceAll(' ', '-'),
    name,
    rarity: 'uncommon',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: cost,
    colors: ['W'],
    effects: [...effects],
  }) as unknown as CardInput;

const POWER = { kind: 'thatCreaturePower' } as const;
const SWORDS = [
  { kind: 'exileTarget', target: { kind: 'targetCreature' } },
  { kind: 'gainLife', amount: POWER, target: { kind: 'thatCreaturesController' } },
] as const;
const CHASTISE = [
  { kind: 'destroyPermanent', target: { kind: 'targetCreature', filter: { combat: 'attacking' } } },
  { kind: 'gainLife', amount: POWER, target: { kind: 'noTarget' } },
] as const;

describe('the exact Swords to Plowshares and Chastise sentences', () => {
  it('parse, validate and render the linked target and power', () => {
    const swords = parseCard(instant('Swords to Plowshares', { W: 1 }, SWORDS));
    expect(validateCard(swords)).toEqual([]);
    expect(renderOracleText(swords)).toBe(
      'Exile target creature. Its controller gains life equal to its power.',
    );
    const chastise = parseCard(instant('Chastise', { generic: 3, W: 1 }, CHASTISE));
    expect(validateCard(chastise)).toEqual([]);
    expect(renderOracleText(chastise)).toBe(
      'Destroy target attacking creature. You gain life equal to its power.',
    );
  });

  it('admits the amount only to the engine-facing schema', () => {
    expect(AmountSchema.parse(POWER)).toEqual(POWER);
    expect(canonicalJson(z.toJSONSchema(ModelEffectSchema, { io: 'output' }))).not.toContain(
      'thatCreaturePower',
    );
  });
});

describe('a linked power with no single creature behind it', () => {
  const violations = (effects: readonly unknown[]) =>
    validateCard(instant('Probe', { W: 1 }, effects) as unknown as Card);

  it('refuses a first-clause use', () => {
    expect(violations([{ kind: 'gainLife', amount: POWER, target: { kind: 'noTarget' } }])).toContainEqual(
      expect.objectContaining({
        code: 'ILLEGAL_REFERENT_AMOUNT',
        path: 'effects[0].amount.kind',
        message: expect.stringContaining('no effect before this one chooses a creature'),
      }),
    );
  });

  it('refuses two earlier creature choices rather than guessing the nearest', () => {
    expect(
      violations([
        { kind: 'tapPermanent', target: { kind: 'targetCreature' } },
        { kind: 'untapPermanent', target: { kind: 'targetCreature' } },
        { kind: 'gainLife', amount: POWER, target: { kind: 'noTarget' } },
      ]),
    ).toContainEqual(
      expect.objectContaining({
        code: 'ILLEGAL_REFERENT_AMOUNT',
        message: expect.stringContaining('2 earlier effects each choose a creature'),
      }),
    );
  });

  it('refuses the amount in any field other than a gainLife amount', () => {
    expect(
      violations([
        { kind: 'tapPermanent', target: { kind: 'targetCreature' } },
        { kind: 'drawCards', count: POWER, target: { kind: 'noTarget' } },
      ]),
    ).toContainEqual(
      expect.objectContaining({ code: 'ILLEGAL_REFERENT_AMOUNT', path: 'effects[1].count.kind' }),
    );
    expect(
      violations([
        { kind: 'tapPermanent', target: { kind: 'targetCreature' } },
        { kind: 'dealDamage', amount: POWER, target: { kind: 'targetPlayer' } },
      ]),
    ).toContainEqual(
      expect.objectContaining({ code: 'ILLEGAL_REFERENT_AMOUNT', path: 'effects[1].amount.kind' }),
    );
  });

  it('refuses a power read after an earlier pump of the same creature, which the snapshot would miss', () => {
    expect(
      violations([
        { kind: 'pumpUntilEndOfTurn', target: { kind: 'targetCreature' }, power: 2, toughness: 0 },
        { kind: 'gainLife', amount: POWER, target: { kind: 'noTarget' } },
      ]),
    ).toContainEqual(
      expect.objectContaining({
        code: 'ILLEGAL_REFERENT_AMOUNT',
        path: 'effects[1].amount.kind',
        message: expect.stringContaining('directly follows the exile or destroy'),
      }),
    );
  });

  it('refuses a power read that is not the second effect, or whose chooser is not an exile or destroy', () => {
    const removal = { kind: 'exileTarget', target: { kind: 'targetCreature' } };
    const gain = { kind: 'gainLife', amount: POWER, target: { kind: 'noTarget' } };
    for (const list of [
      [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }, removal, gain],
      [removal, { kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }, gain],
      [{ kind: 'tapPermanent', target: { kind: 'targetCreature' } }, gain],
    ])
      expect(violations(list)).toContainEqual(expect.objectContaining({ code: 'ILLEGAL_REFERENT_AMOUNT' }));
  });
});
