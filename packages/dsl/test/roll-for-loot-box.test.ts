/** The printed loot box roll: one sentence naming each stated token, hand-authored only. */
import { describe, expect, it } from 'vitest';
import { ModelEffectSchema, parseCard, renderOracleText, type CardInput } from '@mtg/dsl';

const box = (name: string) => ({ name, colors: [], subtypes: ['Crate'], keywords: [] });
const ROLL = {
  kind: 'rollForLootBox',
  bronze: box('Low Crate'),
  silver: box('Mid Crate'),
  gold: box('High Crate'),
};

function sorcery(effect: object): CardInput {
  return {
    kind: 'sorcery',
    id: 'tst-crate-roll',
    name: 'Crate Roll',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 903 },
    manaCost: { generic: 1, R: 1 },
    colors: ['R'],
    effects: [effect],
  } as CardInput;
}

describe('rollForLootBox', () => {
  it('prints the natural-1 rule and each tier, with the bonus when there is one', () => {
    expect(renderOracleText(parseCard(sorcery({ ...ROLL, bonus: 3 })))).toBe(
      'Roll a d20 and add 3. On a natural 1, you get 1 popularity. Otherwise, on 9 or less, create a Low Crate token; on 10–19, create a Mid Crate token; on 20 or more, create a High Crate token.',
    );
    expect(renderOracleText(parseCard(sorcery(ROLL)))).toMatch(/^Roll a d20\. On a natural 1/);
  });

  it('stays outside the generator schema', () => {
    expect(ModelEffectSchema.safeParse(ROLL).success).toBe(false);
  });
});
