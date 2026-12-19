/**
 * One structural walk for everything a card prints on its own account.
 *
 * The token layers are a token the card creates and the abilities printed on
 * it, followed by the one finite child-token tier admitted for Mitotic Slime.
 * The leaf token's effect schema excludes `createToken`, so a parsed card
 * cannot declare a third token generation.
 */
import { describe, expect, it } from 'vitest';
import { parseCard, printedCardSurface, setTokens, validateCard } from '@mtg/dsl';

describe('printedCardSurface', () => {
  it('walks card effects, created tokens, and token abilities exactly once', () => {
    const card = parseCard({
      id: 'tst-surface',
      kind: 'creature',
      name: 'Recruit',
      rarity: 'common',
      set: { code: 'TST', collectorNumber: 1 },
      manaCost: { generic: 2 },
      power: 2,
      toughness: 2,
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfDies',
          effects: [
            {
              kind: 'createToken',
              count: 1,
              token: {
                name: 'Recruit',
                colors: [],
                subtypes: ['Part'],
                keywords: [],
                abilities: [
                  {
                    kind: 'activated',
                    cost: { mana: { generic: 1 }, sacrificeSelf: true },
                    effects: [
                      {
                        kind: 'putCounters',
                        counter: 'hide',
                        count: 1,
                        target: { kind: 'targetCreatureYouControl' },
                      },
                    ],
                  },
                ],
              },
            },
          ],
        },
      ],
    });

    const surface = printedCardSurface(card);
    expect(surface.cardEffects.map((effect) => effect.kind)).toEqual(['createToken']);
    expect(surface.tokens.map((token) => token.name)).toEqual(['Recruit']);
    expect(surface.tokenAbilities.map((ability) => ability.kind)).toEqual(['activated']);
    expect(surface.abilities.map((ability) => ability.kind)).toEqual(['triggered', 'activated']);
    expect(surface.effects.map((effect) => effect.kind)).toEqual(['createToken', 'putCounters']);
  });

  it('includes the rules printed on a transforming Battle back face', () => {
    const card = parseCard({
      id: 'tst-surface-siege',
      kind: 'battle',
      name: 'Invasion of Surfaces',
      rarity: 'rare',
      set: { code: 'TST', collectorNumber: 2 },
      manaCost: { generic: 3, W: 1 },
      colors: ['W'],
      subtypes: ['Siege'],
      defense: 4,
      backFace: {
        kind: 'creature',
        name: 'Surface Victor',
        colors: ['W'],
        subtypes: ['Knight'],
        power: 4,
        toughness: 4,
        abilities: [
          {
            kind: 'triggered',
            condition: 'selfEnters',
            effects: [{ kind: 'gainLife', amount: 2, target: { kind: 'noTarget' } }],
          },
        ],
      },
    });

    const surface = printedCardSurface(card);
    expect(surface.cardEffects.map((effect) => effect.kind)).toEqual(['gainLife']);
    expect(surface.abilities.map((ability) => ability.kind)).toEqual(['triggered']);
    expect(surface.effects.map((effect) => effect.kind)).toEqual(['gainLife']);
  });
});

/**
 * mtg-lab #103: a coin flip's branches are printed on the card, so the surface
 * must carry them. Before the fix the artifact below validated clean and its
 * surface was `[flipCoin]` with no tokens, so the set-token inventory, art
 * planning and Forge export all lost the Recruit.
 */
describe('printedCardSurface over coin-flip branches', () => {
  const RECRUIT = { name: 'Recruit', colors: [], subtypes: ['Part'], keywords: [] };
  const DRAW = { kind: 'drawCards', count: 1, target: { kind: 'noTarget' } };

  function coinArtifact(flip: Record<string, unknown>, extra: Record<string, unknown> = {}) {
    return parseCard({
      id: 'tst-coin-recruiter',
      kind: 'artifact',
      name: 'Coin Recruiter',
      rarity: 'uncommon',
      set: { code: 'TST', collectorNumber: 3 },
      manaCost: { generic: 2 },
      abilities: [
        { kind: 'activated', cost: { mana: {}, tapSelf: true }, effects: [{ kind: 'flipCoin', ...flip }] },
      ],
      ...extra,
    });
  }

  it('includes a token created only when the flip is won, and marks it conditional', () => {
    const card = coinArtifact({ winEffects: [{ kind: 'createToken', count: 1, token: RECRUIT }] });
    expect(validateCard(card)).toEqual([]);
    const surface = printedCardSurface(card);
    expect(surface.cardEffects.map((effect) => effect.kind)).toEqual(['flipCoin', 'createToken']);
    expect(surface.tokens.map((token) => token.name)).toEqual(['Recruit']);
    expect(surface.branchEffects.map((effect) => effect.kind)).toEqual(['createToken']);
    expect(
      surface.effects.filter((effect) => !surface.branchEffects.includes(effect)).map((e) => e.kind),
    ).toEqual(['flipCoin']);
  });

  it('walks both branches in printed order, win before lose', () => {
    const card = coinArtifact({
      winEffects: [DRAW],
      loseEffects: [{ kind: 'sacrificeSelf', target: { kind: 'selfPermanent' } }],
    });
    expect(validateCard(card)).toEqual([]);
    expect(printedCardSurface(card).branchEffects.map((effect) => effect.kind)).toEqual([
      'drawCards',
      'sacrificeSelf',
    ]);
  });

  it('reaches a branch inside one mode of a modal activated ability', () => {
    const card = parseCard({
      id: 'tst-coin-modal',
      kind: 'artifact',
      name: 'Coin Modes',
      rarity: 'rare',
      set: { code: 'TST', collectorNumber: 4 },
      manaCost: { generic: 3 },
      abilities: [
        {
          kind: 'activated',
          cost: { mana: {}, tapSelf: true },
          effects: [],
          modes: [
            { effects: [DRAW] },
            {
              effects: [
                { kind: 'flipCoin', winEffects: [{ kind: 'createToken', count: 1, token: RECRUIT }] },
              ],
            },
          ],
        },
      ],
    });
    expect(validateCard(card)).toEqual([]);
    expect(printedCardSurface(card).tokens.map((token) => token.name)).toEqual(['Recruit']);
  });

  it('feeds the set-token inventory, so a consumer sees the conditional token', () => {
    const card = coinArtifact({ winEffects: [{ kind: 'createToken', count: 1, token: RECRUIT }] });
    expect(setTokens([card]).map((entry) => entry.card.name)).toEqual(['Recruit']);
  });
});
