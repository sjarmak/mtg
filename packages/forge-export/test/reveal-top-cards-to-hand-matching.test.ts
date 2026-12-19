import { describe, expect, it } from 'vitest';
import type { EffectInput } from '@mtg/dsl';
import { transpileCard } from '@mtg/forge-export';
import { spell } from './helpers';

const take = (count: number, filter: object): EffectInput =>
  ({ kind: 'revealTopCardsToHandMatching', count, filter }) as unknown as EffectInput;

describe('take-all top-library Dig export', () => {
  it.each([
    [4, 'land', 'Land'],
    [3, 'creature', 'Creature'],
    [3, 'artifact', 'Artifact'],
  ] as const)('writes the source Dig line for %i %s cards', (count, type, valid) => {
    const result = transpileCard(spell('Probe Spell', [take(count, { cardTypes: [type] })]));
    if (!result.ok) throw new Error(JSON.stringify(result.rejections));
    expect(result.script.text).toContain(
      `SP$ Dig | DigNum$ ${String(count)} | Reveal$ True | ChangeNum$ All | ChangeValid$ ${valid} | DestinationZone2$ Graveyard`,
    );
  });

  it('refuses a filter without an exact source-attested Dig profile', () => {
    for (const filter of [
      { cardTypes: ['enchantment'] },
      { cardTypes: ['land'], supertypes: ['basic'] },
      { cardTypes: ['creature', 'land'] },
    ]) {
      const result = transpileCard(spell('Probe Spell', [take(3, filter)]));
      expect(result.ok, JSON.stringify(filter)).toBe(false);
      if (!result.ok) expect(result.rejections.map(({ code }) => code)).toContain('UNMAPPED_EFFECT_KIND');
    }
  });
});
