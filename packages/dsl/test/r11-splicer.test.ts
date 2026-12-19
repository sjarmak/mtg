import { describe, expect, it } from 'vitest';
import {
  HAND_AUTHORED_TARGETS,
  LEGAL_TARGETS,
  mana,
  parseCard,
  renderOracleText,
  validateCard,
  type CardInput,
  type TargetSpec,
} from '@mtg/dsl';

function creatureWithActivation(
  name: string,
  target: TargetSpec,
  cost: { readonly generic?: number; readonly tapSelf?: boolean } = { generic: 1 },
): CardInput {
  return {
    kind: 'creature',
    id: `tst-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    name,
    rarity: 'uncommon',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: mana({ generic: 3, G: 1 }),
    colors: ['G'],
    subtypes: ['Phyrexian', 'Human', 'Artificer'],
    power: 1,
    toughness: 1,
    abilities: [
      {
        kind: 'activated',
        cost: {
          mana: cost.generic === undefined ? mana({}) : mana({ generic: cost.generic }),
          ...(cost.tapSelf === true ? { tapSelf: true } : {}),
        },
        effects: [{ kind: 'regeneratePermanent', target }],
      },
    ],
  };
}

describe('targeted regeneratePermanent DSL', () => {
  it('validates and renders Vital Splicer exactly', () => {
    const card = parseCard({
      kind: 'creature',
      id: 'nph-vital-splicer',
      name: 'Vital Splicer',
      rarity: 'uncommon',
      set: { code: 'NPH', collectorNumber: 125 },
      manaCost: mana({ generic: 3, G: 1 }),
      colors: ['G'],
      subtypes: ['Phyrexian', 'Human', 'Artificer'],
      power: 1,
      toughness: 1,
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          printedSourceReference: 'thisCreature',
          effects: [
            {
              kind: 'createToken',
              count: 1,
              token: {
                name: 'Phyrexian Golem',
                power: 3,
                toughness: 3,
                colors: [],
                subtypes: ['Phyrexian', 'Golem'],
                keywords: [],
                artifact: true,
              },
            },
          ],
        },
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 1 }) },
          effects: [
            {
              kind: 'regeneratePermanent',
              target: { kind: 'targetPermanentYouControl', filter: { subtypes: ['Golem'] } },
            },
          ],
        },
      ],
    });

    expect(renderOracleText(card)).toBe(
      'When this creature enters, create a 3/3 colorless Phyrexian Golem artifact creature token.\n{1}: Regenerate target Golem you control.',
    );
  });

  it('keeps targeted regeneratePermanent hand-authored only', () => {
    expect(LEGAL_TARGETS.regeneratePermanent).toEqual([]);
    expect(HAND_AUTHORED_TARGETS.regeneratePermanent).toEqual(
      expect.arrayContaining([
        'equippedCreature',
        'noTarget',
        'targetCreature',
        'targetCreatureYouControl',
        'targetPermanent',
        'targetPermanentYouControl',
      ]),
    );
  });

  it.each([
    [
      'subtype you control',
      { kind: 'targetPermanentYouControl', filter: { subtypes: ['Golem'] } } satisfies TargetSpec,
      '{1}: Regenerate target Golem you control.',
    ],
    [
      'another subtype you control',
      {
        kind: 'targetPermanentYouControl',
        filter: { subtypes: ['Golem'] },
        excludeSource: true,
      } satisfies TargetSpec,
      '{1}: Regenerate another target Golem you control.',
    ],
    [
      'subtype any controller',
      { kind: 'targetPermanent', filter: { subtypes: ['Treefolk'] } } satisfies TargetSpec,
      '{1}: Regenerate target Treefolk.',
    ],
    [
      'another subtype any controller',
      { kind: 'targetPermanent', filter: { subtypes: ['Goblin'] }, excludeSource: true } satisfies TargetSpec,
      '{1}: Regenerate another target Goblin.',
    ],
    [
      'artifact permanent',
      { kind: 'targetPermanent', filter: { cardTypes: ['artifact'] } } satisfies TargetSpec,
      '{1}: Regenerate target artifact.',
    ],
    ['target creature', { kind: 'targetCreature' } satisfies TargetSpec, '{1}: Regenerate target creature.'],
    [
      'target creature you control',
      { kind: 'targetCreatureYouControl' } satisfies TargetSpec,
      '{1}: Regenerate target creature you control.',
    ],
    [
      'target subtype creature you control',
      { kind: 'targetCreatureYouControl', filter: { subtypes: ['Golem'] } } satisfies TargetSpec,
      '{1}: Regenerate target Golem creature you control.',
    ],
  ])('renders %s accurately', (_label, target, expected) => {
    const card = parseCard(creatureWithActivation('Regenerator', target));
    expect(renderOracleText(card)).toBe(expected);
  });

  it('validates and renders an instant targeting a creature', () => {
    const card = parseCard({
      kind: 'instant',
      id: 'dgm-mending-touch',
      name: 'Mending Touch',
      rarity: 'common',
      set: { code: 'DGM', collectorNumber: 44 },
      manaCost: mana({ G: 1 }),
      colors: ['G'],
      effects: [{ kind: 'regeneratePermanent', target: { kind: 'targetCreature' } }],
    });
    expect(renderOracleText(card)).toBe('Regenerate target creature.');
  });

  it('refuses excludeSource on a spell', () => {
    const violations = validateCard({
      kind: 'instant',
      id: 'tst-bad-another',
      name: 'Bad Another',
      rarity: 'common',
      set: { code: 'TST', collectorNumber: 2 },
      manaCost: mana({ G: 1 }),
      colors: ['G'],
      effects: [{ kind: 'regeneratePermanent', target: { kind: 'targetCreature', excludeSource: true } }],
    });
    expect(violations.some((v) => v.code === 'SOURCE_EXCLUSION_INVALID')).toBe(true);
  });

  it('refuses player targets, plural counts, invalid subtypes, and mixed scope with target', () => {
    const playerViolations = validateCard(creatureWithActivation('Bad Player', { kind: 'targetPlayer' }));
    expect(playerViolations.some((v) => v.code === 'ILLEGAL_TARGET_IN_ABILITY')).toBe(true);

    const pluralViolations = validateCard(
      creatureWithActivation('Bad Plural', { kind: 'targetCreature', count: 2 }),
    );
    expect(pluralViolations.some((v) => v.code === 'ILLEGAL_TARGET_COUNT')).toBe(true);

    const anyNumberViolations = validateCard(
      creatureWithActivation('Bad AnyNumber', { kind: 'targetCreature', anyNumber: true }),
    );
    expect(anyNumberViolations.some((v) => v.code === 'ILLEGAL_TARGET_COUNT')).toBe(true);

    const subtypeViolations = validateCard({
      kind: 'instant',
      id: 'tst-bad-subtype',
      name: 'Bad Subtype',
      rarity: 'common',
      set: { code: 'TST', collectorNumber: 4 },
      manaCost: mana({ G: 1 }),
      colors: ['G'],
      effects: [
        {
          kind: 'regeneratePermanent',
          target: { kind: 'targetPermanentYouControl', filter: { subtypes: ['golem'] } },
        },
      ],
    });
    expect(subtypeViolations.some((v) => v.code === 'INVALID_SUBTYPE')).toBe(true);

    const scopedViolations = validateCard({
      kind: 'instant',
      id: 'tst-bad-scope',
      name: 'Bad Scope',
      rarity: 'common',
      set: { code: 'TST', collectorNumber: 3 },
      manaCost: mana({ G: 1 }),
      colors: ['G'],
      effects: [
        {
          kind: 'regeneratePermanent',
          target: { kind: 'targetPermanentYouControl', filter: { subtypes: ['Golem'] } },
          scope: 'permanentsYouControl',
          scopeFilter: { cardTypes: ['creature'] },
        },
      ],
    });
    expect(scopedViolations.some((v) => v.code === 'ILLEGAL_EFFECT_SCOPE')).toBe(true);
  });
});
