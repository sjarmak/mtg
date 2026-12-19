import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { parseCard } from '@mtg/dsl';
import type { Effect } from '@mtg/dsl';
import { FORGE_EFFECTS, transpileEffect } from '../src/effect-script';
import { FORGE_EFFECT_FIELDS } from '../src/effect-fields';
import { newlyAllowed, wideningViolations } from '../src/fields-widening';
import { unlistedFields } from '../src/unlisted-fields';

const damage = { kind: 'dealDamage', amount: 2, target: { kind: 'noTarget' } } as unknown as Effect;
const token = {
  kind: 'createToken',
  count: 1,
  token: { name: 'Spirit', power: 1, toughness: 1, colors: ['W'], subtypes: ['Spirit'], keywords: [] },
} as unknown as Effect;

function refusal(effect: Effect) {
  const result = transpileEffect(effect, 'c1', 'effects[0]');
  return result.ok ? undefined : result.rejections[0];
}

describe('forge effect fields', () => {
  it('lists only kinds the table maps', () => {
    const mapped = new Set(Object.keys(FORGE_EFFECTS));
    expect(Object.keys(FORGE_EFFECT_FIELDS).filter((kind) => !mapped.has(kind))).toEqual([]);
  });

  it('refuses a top-level field its mapping does not list', () => {
    const rejected = refusal({ ...damage, futureField: true } as unknown as Effect);
    expect(rejected?.code).toBe('UNMAPPED_EFFECT_KIND');
    expect(rejected?.message).toMatch(/futureField/);
  });

  it('refuses a field nested in an existing field, such as a token property', () => {
    const nested = {
      ...token,
      token: { ...(token as { token: object }).token, legendary: true },
    } as unknown as Effect;
    expect(unlistedFields(token)).toEqual([]);
    expect(unlistedFields(nested)).toEqual(['token.legendary']);
    expect(refusal(nested)?.message).toMatch(/token\.legendary/);
  });

  it('refuses a field nested in an array element', () => {
    const nested = {
      ...token,
      token: { ...(token as { token: object }).token, abilities: [{ kind: 'x', brandNew: 1 }] },
    } as unknown as Effect;
    expect(unlistedFields(nested).some((path) => path.endsWith('brandNew'))).toBe(true);
  });

  it('refuses an effect kind that has no row at all', () => {
    expect(unlistedFields({ kind: 'notYetReviewed' })).toEqual(['notYetReviewed']);
  });

  it('keeps parsed cards transpiling as before', () => {
    const card = parseCard({
      kind: 'sorcery',
      id: 'fe-1',
      name: 'Field Probe',
      rarity: 'common',
      set: { code: 'CSTM', collectorNumber: 9 },
      manaCost: { generic: 1, R: 1 },
      colors: ['R'],
      effects: [{ kind: 'loseLife', amount: 1, players: 'eachOpponent', target: { kind: 'noTarget' } }],
    });
    expect(unlistedFields(card.effects[0] as Effect)).toEqual([]);
    expect(transpileEffect(card.effects[0] as Effect, card.id, 'effects[0]').ok).toBe(true);
  });
});

describe('derived fields', () => {
  it('accepts the spellSelection that overload adds to counterSpell', () => {
    const effect = { kind: 'counterSpell', spellSelection: 'targetSpellYouDontControl' } as unknown as Effect;
    expect(unlistedFields(effect)).toEqual([]);
  });
});

describe('the committed field list', () => {
  it('refuses unnamed schema paths at export and fails only on an unreviewed widening', () => {
    const result = spawnSync(
      process.execPath,
      ['--import', 'tsx', 'packages/forge-export/tools/effect-fields-check.ts'],
      { encoding: 'utf8' },
    );
    expect(result.stdout).toMatch(/schema paths are unnamed and refuse at export/);
    expect(result.status).toBe(0);
  });

  it('reports a newly allowed field unless a mapping edit and a test name it', () => {
    const base = { dealDamage: { '': 'amount kind' } };
    const head = { dealDamage: { '': 'amount futureField kind' } };
    const added = newlyAllowed(base, head);
    expect(added).toEqual(['dealDamage||futureField']);
    expect(wideningViolations(added, [], [])).toHaveLength(1);
    expect(wideningViolations(added, ['+ dealDamage reads futureField'], [])).toHaveLength(1);
    expect(wideningViolations(added, [], ["+ expect(x).toContain('futureField')"])).toHaveLength(1);
    expect(
      wideningViolations(added, ['+ dealDamage reads futureField'], ["+ expect(x).toContain('futureField')"]),
    ).toEqual([]);
    expect(newlyAllowed(head, head)).toEqual([]);
  });
});
