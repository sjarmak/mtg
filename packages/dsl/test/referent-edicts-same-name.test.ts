import { describe, expect, it } from 'vitest';
import { renderOracleText, safeParseCard, validateCard } from '../src/index';
import type { CardInput } from '../src/index';

const TOUGHNESS = { kind: 'sacrificedPermanentToughnessThisResolution' } as const;
const NONE = { kind: 'noTarget' } as const;

function spell(name: string, effects: object[], kind: 'instant' | 'sorcery' = 'instant'): CardInput {
  return {
    kind,
    id: `tst-${name.toLowerCase().replaceAll(' ', '-')}`,
    name,
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 1 },
    colors: ['B'],
    manaCost: { generic: 2, B: 1 },
    effects,
  } as unknown as CardInput;
}

const edict = (extra: object = {}) => ({
  kind: 'sacrificePermanent',
  target: { kind: 'targetOpponent' },
  ...extra,
});
const gain = (target: object = NONE) => ({ kind: 'gainLife', amount: TOUGHNESS, target });
const codes = (input: CardInput) => validateCard(input).map((violation) => violation.code);

describe('sacrificedPermanentToughnessThisResolution', () => {
  it('prints the edict and its life gain as Oracle does', () => {
    const tribute = safeParseCard(spell('Tribute to Hunger', [edict(), gain()]));
    if (!tribute.ok) throw new Error(JSON.stringify(tribute.violations));
    expect(renderOracleText(tribute.card)).toBe(
      "Target opponent sacrifices a creature of their choice. You gain life equal to that creature's toughness.",
    );
  });

  it('refuses an amount with no earlier sacrifice to read', () => {
    expect(codes(spell('No Edict', [gain()]))).toContain('ILLEGAL_REFERENT_AMOUNT');
  });

  it('refuses two earlier sacrifices, which leave the amount two possible readings', () => {
    expect(codes(spell('Double Edict', [edict(), edict(), gain()]))).toContain('ILLEGAL_REFERENT_AMOUNT');
  });

  it('refuses a sacrifice of several permanents, and of a non-creature, because the text says "that creature"', () => {
    expect(codes(spell('Two Creatures', [edict({ count: 2 }), gain()]))).toContain('ILLEGAL_REFERENT_AMOUNT');
    expect(
      codes(spell('Artifact Edict', [edict({ filter: { cardTypes: ['artifact'] } }), gain()])),
    ).toContain('ILLEGAL_REFERENT_AMOUNT');
  });
});

describe('targetAndCreaturesSharingName', () => {
  const group = (effect: object) => spell('Same Name', [effect], 'sorcery');

  it('is legal on a creature-targeted exile and pump', () => {
    expect(
      codes(
        group({
          kind: 'exileTarget',
          target: { kind: 'targetCreature' },
          scope: 'targetAndCreaturesSharingName',
        }),
      ),
    ).toEqual([]);
    expect(
      codes(
        group({
          kind: 'pumpUntilEndOfTurn',
          power: -3,
          toughness: -3,
          target: { kind: 'targetCreature' },
          scope: 'targetAndCreaturesSharingName',
        }),
      ),
    ).toEqual([]);
  });

  it('is refused on a primitive that does not list it, on a non-creature target, and beside a filter', () => {
    expect(
      codes(
        group({
          kind: 'destroyPermanent',
          target: { kind: 'targetCreature' },
          scope: 'targetAndCreaturesSharingName',
        }),
      ),
    ).toContain('ILLEGAL_EFFECT_SCOPE');
    expect(
      codes(
        group({
          kind: 'exileTarget',
          target: { kind: 'targetPermanent' },
          scope: 'targetAndCreaturesSharingName',
        }),
      ),
    ).toContain('ILLEGAL_EFFECT_SCOPE');
    expect(
      codes(
        group({
          kind: 'exileTarget',
          target: { kind: 'targetCreature' },
          scope: 'targetAndCreaturesSharingName',
          scopeFilter: { cardTypes: ['creature'] },
        }),
      ),
    ).toContain('ILLEGAL_EFFECT_SCOPE');
  });
});

describe('targetAndPermanentsSharingName and the creature-power mill', () => {
  const sorcery = (effects: object[]) => spell('Pulse', effects, 'sorcery');
  const pulse = (target: object, scope = 'targetAndPermanentsSharingName') => ({
    kind: 'destroyPermanent',
    target,
    scope,
  });

  it('is legal on a destroy aimed at a permanent, and refused on a creature slot or an exile', () => {
    expect(
      codes(sorcery([pulse({ kind: 'targetPermanent', filter: { excludeCardTypes: ['land'] } })])),
    ).toEqual([]);
    expect(codes(sorcery([pulse({ kind: 'targetCreature' })]))).toContain('ILLEGAL_EFFECT_SCOPE');
    expect(
      codes(
        sorcery([
          {
            kind: 'exileTarget',
            target: { kind: 'targetPermanent' },
            scope: 'targetAndPermanentsSharingName',
          },
        ]),
      ),
    ).toContain('ILLEGAL_EFFECT_SCOPE');
  });

  it('the creature scope is legal on damage and refused on destroy', () => {
    expect(
      codes(
        sorcery([
          {
            kind: 'dealDamage',
            amount: 4,
            target: { kind: 'targetCreature' },
            scope: 'targetAndCreaturesSharingName',
          },
        ]),
      ),
    ).toEqual([]);
    expect(codes(sorcery([pulse({ kind: 'targetCreature' }, 'targetAndCreaturesSharingName')]))).toContain(
      'ILLEGAL_EFFECT_SCOPE',
    );
  });

  const destroyCreature = {
    kind: 'destroyPermanent',
    target: { kind: 'targetPermanent', filter: { cardTypes: ['creature'], excludeCardTypes: ['artifact'] } },
  };
  const mill = (count: object) => ({ kind: 'millCards', count, target: { kind: 'thatCreaturesController' } });

  it('prints Grisly Spectacle and refuses the power mill with nothing earlier to read', () => {
    const ok = safeParseCard(
      spell('Grisly Spectacle', [destroyCreature, mill({ kind: 'thatCreaturePower' })]),
    );
    if (!ok.ok) throw new Error(JSON.stringify(ok.violations));
    expect(renderOracleText(ok.card)).toBe(
      "Destroy target nonartifact creature. Its controller mills cards equal to that creature's power.",
    );
    expect(codes(spell('Lonely Mill', [mill({ kind: 'thatCreaturePower' })]))).toContain(
      'ILLEGAL_REFERENT_AMOUNT',
    );
  });

  it('Heal the Scars prints as one regenerate then a toughness life gain', () => {
    const heal = safeParseCard(
      spell('Heal the Scars', [
        { kind: 'regeneratePermanent', target: { kind: 'targetCreature' } },
        { kind: 'gainLife', amount: { kind: 'thatCreatureToughness' }, target: NONE },
      ]),
    );
    if (!heal.ok) throw new Error(JSON.stringify(heal.violations));
    expect(renderOracleText(heal.card)).toBe(
      "Regenerate target creature. You gain life equal to that creature's toughness.",
    );
  });
});
