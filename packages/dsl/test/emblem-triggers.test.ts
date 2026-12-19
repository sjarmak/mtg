import { describe, expect, it } from 'vitest';
import { CardEffectSchema, ModelEffectSchema, parseCard, renderOracleText } from '../src/index';

const emblem = {
  name: 'Probe Emblem',
  triggers: [{ kind: 'triggered', event: { kind: 'draws' }, effects: [{ kind: 'loseLife', amount: 2 }] }],
} as const;
const give = { kind: 'giveEmblem', target: { kind: 'targetOpponent' }, emblem } as const;

function walker(effects: unknown) {
  return parseCard({
    kind: 'planeswalker',
    id: 'tst-trigger-emblem-walker',
    name: 'Trigger Emblem Probe',
    rarity: 'mythic',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { generic: 7 },
    colors: [],
    supertypes: ['legendary'],
    subtypes: ['Probe'],
    startingLoyalty: 5,
    printedLoyaltyUnbracketed: true,
    abilities: [{ kind: 'activated', cost: { mana: {} }, loyaltyCost: -8, effects }],
  });
}

describe('emblems carrying a triggered ability', () => {
  it('prints the Oracle line of a given emblem with a draw trigger', () => {
    expect(renderOracleText(walker([give]))).toBe(
      '−8: Target opponent gets an emblem with "Whenever a player draws a card, you lose 2 life."',
    );
  });

  it('prints a created emblem whose trigger watches only its controller’s draws', () => {
    const own = {
      kind: 'createEmblem',
      emblem: {
        name: 'Own',
        triggers: [
          {
            kind: 'triggered',
            event: { kind: 'draws', controller: 'you' },
            effects: [{ kind: 'loseLife', amount: 3 }],
          },
        ],
      },
    };
    expect(renderOracleText(walker([own]))).toBe(
      '−8: You get an emblem with "Whenever you draw a card, you lose 3 life."',
    );
  });

  it('prints a cast trigger that mills a target opponent (Jace, Telepath Unbound)', () => {
    const jace = {
      kind: 'createEmblem',
      emblem: {
        name: 'Jace Emblem',
        triggers: [
          {
            kind: 'triggered',
            event: { kind: 'casts', subject: { controller: 'you', filter: {} } },
            effects: [{ kind: 'millCards', count: 5, target: { kind: 'targetOpponent' } }],
          },
        ],
      },
    };
    expect(renderOracleText(walker([jace]))).toBe(
      '−8: You get an emblem with "Whenever you cast a spell, target opponent mills five cards."',
    );
  });

  it('is hand-authored: the model-facing schema refuses it, the engine schema keeps the target', () => {
    expect(ModelEffectSchema.safeParse(give).success).toBe(false);
    expect(CardEffectSchema.safeParse(give).success).toBe(true);
    const { target: _target, ...untargeted } = give;
    expect(CardEffectSchema.safeParse(untargeted).success).toBe(false);
    expect(CardEffectSchema.safeParse({ ...give, emblem: { name: 'x', triggers: [] } }).success).toBe(false);
  });
  it.each([
    [
      {
        name: 'V',
        triggers: [
          {
            kind: 'triggered',
            event: { kind: 'casts', subject: { controller: 'you', filter: {} } },
            effects: [{ kind: 'exileTarget', target: { kind: 'targetPermanent' } }],
          },
        ],
      },
      'You get an emblem with "Whenever you cast a spell, exile target permanent."',
    ],
    [
      {
        name: 'C',
        triggers: [
          {
            kind: 'triggered',
            event: { kind: 'casts', subject: { controller: 'you', filter: {} } },
            effects: [{ kind: 'dealDamage', amount: 5, target: { kind: 'anyTarget' } }],
          },
        ],
      },
      'You get an emblem with "Whenever you cast a spell, this emblem deals 5 damage to any target."',
    ],
    [
      {
        name: 'D',
        abilities: [
          {
            kind: 'static',
            scope: 'creaturesYouControl',
            modifications: [
              { kind: 'grantKeyword', keyword: 'doubleStrike' },
              { kind: 'grantKeyword', keyword: 'trample' },
              { kind: 'grantKeyword', keyword: 'hexproof' },
              { kind: 'grantKeyword', keyword: 'haste' },
            ],
          },
        ],
      },
      'You get an emblem with "Creatures you control have double strike, trample, hexproof, and haste."',
    ],
    [
      {
        name: 'T',
        triggers: [
          {
            kind: 'triggered',
            event: { kind: 'draws', controller: 'you' },
            effects: [{ kind: 'exileTarget', target: { kind: 'targetPermanentOpponentControls' } }],
          },
        ],
      },
      'You get an emblem with "Whenever you draw a card, exile target permanent an opponent controls."',
    ],
    [
      {
        name: 'N',
        triggers: [
          {
            kind: 'triggered',
            event: { kind: 'enters', subject: { controller: 'you', filter: { cardTypes: ['land'] } } },
            optional: true,
            effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
          },
        ],
      },
      'You get an emblem with "Whenever a land you control enters, you may draw a card."',
    ],
    [
      {
        name: 'N',
        triggers: [
          {
            kind: 'triggered',
            event: {
              kind: 'casts',
              subject: { controller: 'you', filter: { excludeCardTypes: ['creature'] } },
            },
            effects: [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }],
          },
        ],
      },
      'You get an emblem with "Whenever you cast a noncreature spell, this emblem deals 2 damage to any target."',
    ],
  ])('prints a general emblem as its Oracle quote', (emblemSpec, quote) => {
    const text = renderOracleText(walker([{ kind: 'createEmblem', emblem: emblemSpec }]));
    expect(text).toBe(`−8: ${quote}`);
  });

  it('refuses a trigger on a source permanent, since an emblem has none', () => {
    const watchingSelf = {
      name: 'x',
      triggers: [
        {
          kind: 'triggered',
          event: { kind: 'enters', subject: { self: true, filter: {} } },
          effects: [{ kind: 'loseLife', amount: 1 }],
        },
      ],
    };
    expect(CardEffectSchema.safeParse({ kind: 'createEmblem', emblem: watchingSelf }).success).toBe(false);
  });
});
