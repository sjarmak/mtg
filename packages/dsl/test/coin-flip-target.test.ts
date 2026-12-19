/** A coin flip on a spell or trigger whose branch chooses one target (mtg-lab #378). */
import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, safeParseCard, triggerChoosesTargets, type CardInput } from '@mtg/dsl';

function spell(effects: readonly unknown[]): CardInput {
  return {
    kind: 'sorcery',
    id: 'tst-lucky-blast',
    name: 'Lucky Blast',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 901 },
    manaCost: { generic: 1, R: 1 },
    colors: ['R'],
    effects,
  } as CardInput;
}

const BLAST = {
  kind: 'flipCoin',
  winEffects: [{ kind: 'dealDamage', amount: 4, target: { kind: 'anyTarget' } }],
  loseEffects: [{ kind: 'gainLife', amount: 2, target: { kind: 'noTarget' } }],
} as const;

describe('a coin flip with a targeted branch', () => {
  it('prints on a spell, naming the target inside the winning branch', () => {
    expect(renderOracleText(parseCard(spell([BLAST])))).toBe(
      'Flip a coin. If you win the flip, Lucky Blast deals 4 damage to any target. If you lose the flip, you gain 2 life.',
    );
  });

  it('makes a triggered ability owe its target when it goes on the stack', () => {
    const imp = parseCard({
      kind: 'creature',
      id: 'tst-coin-imp',
      name: 'Coin Imp',
      rarity: 'common',
      set: { code: 'TST', collectorNumber: 902 },
      manaCost: { generic: 2, R: 1 },
      colors: ['R'],
      subtypes: ['Imp'],
      power: 2,
      toughness: 2,
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [
            {
              kind: 'flipCoin',
              winEffects: [
                { kind: 'dealDamage', amount: 3, target: { kind: 'targetCreatureYouDontControl' } },
              ],
            },
          ],
        },
      ],
    } as CardInput);
    const [trigger] = imp.abilities;

    expect(renderOracleText(imp)).toBe(
      "When Coin Imp enters the battlefield, flip a coin. If you win the flip, it deals 3 damage to target creature you don't control.",
    );
    expect(trigger?.kind === 'triggered' && triggerChoosesTargets(trigger)).toBe(true);
  });

  it('refuses a spell branch that names the spell as a body on the battlefield', () => {
    const result = safeParseCard(
      spell([
        { kind: 'flipCoin', winEffects: [{ kind: 'sacrificeSelf', target: { kind: 'selfPermanent' } }] },
      ]),
    );

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.violations).toContainEqual(
      expect.objectContaining({ path: 'effects[0].winEffects[0].target.kind' }),
    );
  });

  it('refuses a plural target in a branch', () => {
    const result = safeParseCard(
      spell([
        {
          kind: 'flipCoin',
          winEffects: [{ kind: 'tapPermanent', target: { kind: 'targetCreature', count: 2 } }],
        },
      ]),
    );

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.violations).toContainEqual(
      expect.objectContaining({ code: 'RANDOM_BRANCH_INVALID', path: 'effects[0].winEffects[0]' }),
    );
  });
});
