import { describe, expect, it } from 'vitest';
import { parseCard, validateCard } from '@mtg/dsl';

function spell(effect: object) {
  return parseCard({
    kind: 'sorcery',
    id: 'opp-permanent',
    name: 'Opponent Permanent',
    set: { code: 'TST', collectorNumber: 1 },
    rarity: 'common',
    manaCost: { generic: 2, R: 1 },
    colors: ['R'],
    effects: [effect],
  });
}

describe('targetPermanentOpponentControls on destroy and bounce', () => {
  it.each([
    ['destroyPermanent', {}],
    ['destroyPermanent', { filter: { cardTypes: ['land'] } }],
    ['returnToHand', {}],
    ['returnToHand', { filter: { cardTypes: ['artifact'] } }],
  ] as const)('%s admits the opponent-controlled permanent target %j', (kind, extra) => {
    const target = { kind: 'targetPermanentOpponentControls', ...extra };
    expect(validateCard(spell({ kind, target }))).toEqual([]);
  });

  it.each([
    ['destroyPermanent', 'targetPermanentYouNeitherOwnNorControl'],
    ['returnToHand', 'targetOpponent'],
  ] as const)('%s still refuses %s, a kind outside its row', (kind, targetKind) => {
    expect(() => validateCard(spell({ kind, target: { kind: targetKind } }))).toThrow(
      /ILLEGAL_TARGET_FOR_EFFECT/,
    );
  });
});
