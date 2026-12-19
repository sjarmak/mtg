/**
 * Opponent-controlled creature targets on `tapPermanent` and `pumpUntilEndOfTurn` (#535).
 *
 * Cards printing "target creature an opponent controls" (e.g., Frost Lynx,
 * Heavy Infantry, Territorial Hammerskull, Eyeblight Assassin) must validate
 * with `targetCreatureOpponentControls` rather than collapsing to
 * `targetCreatureYouDontControl`, which is exact only at two seats.
 */
import { describe, expect, it } from 'vitest';
import {
  legalTargetsFor,
  ModelEffectSchema,
  ModelTargetSpecSchema,
  parseCard,
  renderOracleText,
  safeParseCard,
  type CardInput,
} from '@mtg/dsl';

function etbTapper(targetKind: string, doesNotUntap = false): CardInput {
  return {
    kind: 'creature',
    id: doesNotUntap ? 'tst-frost-tapper' : 'tst-etb-tapper',
    name: doesNotUntap ? 'Frost Titan' : 'Tapper',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: doesNotUntap ? 1 : 2 },
    manaCost: { generic: 2, W: 1 },
    colors: ['W'],
    power: 2,
    toughness: 2,
    subtypes: ['Kor', 'Soldier'],
    abilities: [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        effects: [
          {
            kind: 'tapPermanent',
            target: { kind: targetKind },
            ...(doesNotUntap ? { doesNotUntap: true } : {}),
          },
        ],
      },
    ],
  } as unknown as CardInput;
}

function attackTapper(targetKind: string): CardInput {
  return {
    kind: 'creature',
    id: 'tst-attack-tapper',
    name: 'Attacker',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 3 },
    manaCost: { generic: 2, W: 1 },
    colors: ['W'],
    power: 2,
    toughness: 3,
    subtypes: ['Dinosaur'],
    abilities: [
      {
        kind: 'triggered',
        condition: 'selfAttacks',
        effects: [{ kind: 'tapPermanent', target: { kind: targetKind } }],
      },
    ],
  } as unknown as CardInput;
}

function etbShrinker(targetKind: string): CardInput {
  return {
    kind: 'creature',
    id: 'tst-etb-assassin',
    name: 'Assassin',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 4 },
    manaCost: { generic: 2, B: 1 },
    colors: ['B'],
    power: 2,
    toughness: 2,
    subtypes: ['Elf', 'Assassin'],
    abilities: [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        effects: [
          {
            kind: 'pumpUntilEndOfTurn',
            power: -1,
            toughness: -1,
            target: { kind: targetKind },
          },
        ],
      },
    ],
  } as unknown as CardInput;
}

describe('targetCreatureOpponentControls on tapPermanent and pumpUntilEndOfTurn', () => {
  it('admits targetCreatureOpponentControls on both rows while keeping unrelated targets refused', () => {
    expect(legalTargetsFor('tapPermanent')).toContain('targetCreatureOpponentControls');
    expect(legalTargetsFor('pumpUntilEndOfTurn')).toContain('targetCreatureOpponentControls');

    expect(safeParseCard(etbTapper('targetCreatureOpponentControls')).ok).toBe(true);
    expect(safeParseCard(etbTapper('targetCreatureOpponentControls', true)).ok).toBe(true);
    expect(safeParseCard(attackTapper('targetCreatureOpponentControls')).ok).toBe(true);
    expect(safeParseCard(etbShrinker('targetCreatureOpponentControls')).ok).toBe(true);

    // Existing YouDontControl spellings remain legal; unrelated non-creature kinds stay refused.
    expect(safeParseCard(etbTapper('targetCreatureYouDontControl')).ok).toBe(true);
    expect(safeParseCard(etbShrinker('targetCreatureYouDontControl')).ok).toBe(true);
    expect(safeParseCard(etbTapper('targetArtifactOrEnchantment')).ok).toBe(false);
    expect(safeParseCard(etbShrinker('targetArtifactOrEnchantment')).ok).toBe(false);
  });

  it('renders opponent-controlled Oracle text verbatim', () => {
    expect(renderOracleText(parseCard(etbTapper('targetCreatureOpponentControls')))).toBe(
      'When Tapper enters the battlefield, tap target creature an opponent controls.',
    );
    expect(renderOracleText(parseCard(etbTapper('targetCreatureOpponentControls', true)))).toBe(
      "When Frost Titan enters the battlefield, tap target creature an opponent controls. That creature doesn't untap during its controller's next untap step.",
    );
    expect(renderOracleText(parseCard(attackTapper('targetCreatureOpponentControls')))).toBe(
      'Whenever Attacker attacks, tap target creature an opponent controls.',
    );
    expect(renderOracleText(parseCard(etbShrinker('targetCreatureOpponentControls')))).toBe(
      'When Assassin enters the battlefield, target creature an opponent controls gets -1/-1 until end of turn.',
    );
  });

  it('keeps targetCreatureOpponentControls hand-authored outside the model-visible schemas', () => {
    expect(ModelTargetSpecSchema.safeParse({ kind: 'targetCreatureOpponentControls' }).success).toBe(false);
    expect(
      ModelEffectSchema.safeParse({
        kind: 'tapPermanent',
        target: { kind: 'targetCreatureOpponentControls' },
      }).success,
    ).toBe(false);
    expect(
      ModelEffectSchema.safeParse({
        kind: 'pumpUntilEndOfTurn',
        power: -1,
        toughness: -1,
        target: { kind: 'targetCreatureOpponentControls' },
      }).success,
    ).toBe(false);
  });
});
