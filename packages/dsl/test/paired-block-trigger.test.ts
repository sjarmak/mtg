/** The paired block trigger's shape: hand-authored, one retained referent, exact printed text. */
import { describe, expect, it } from 'vitest';
import type { CardInput } from '../src/index';
import {
  MODEL_TRIGGER_CONDITIONS,
  TRIGGERING_CREATURE_CONDITIONS,
  parseCard,
  renderOracleText,
  safeParseCard,
} from '../src/index';

const PREFIX = 'Whenever this creature blocks or becomes blocked by a creature, ';

function wurm(effects: unknown[], condition = 'selfBlocksOrIsBlockedByCreature'): CardInput {
  return {
    kind: 'creature',
    id: 'isd-engulfing-slagwurm',
    name: 'Engulfing Slagwurm',
    rarity: 'rare',
    set: { code: 'ISD', collectorNumber: 1 },
    manaCost: { generic: 5, G: 2 },
    colors: ['G'],
    subtypes: ['Wurm'],
    keywords: [],
    keywordAbilities: [],
    power: 7,
    toughness: 7,
    abilities: [{ kind: 'triggered', condition, printedSourceReference: 'thisCreature', effects }],
  } as unknown as CardInput;
}

const DESTROY_AND_GAIN = [
  { kind: 'destroyPermanent', target: { kind: 'triggeringCreature' } },
  { kind: 'gainLife', amount: { kind: 'triggeringCreatureToughness' }, target: { kind: 'noTarget' } },
];

function violationsOf(input: CardInput): readonly string[] {
  const parsed = safeParseCard(input);
  return parsed.ok ? [] : parsed.violations.map((violation) => `${violation.code} ${violation.path}`);
}

describe('selfBlocksOrIsBlockedByCreature', () => {
  it('renders the printed Oracle text of its three cards', () => {
    expect(renderOracleText(parseCard(wurm(DESTROY_AND_GAIN)))).toBe(
      `${PREFIX}destroy that creature. You gain life equal to that creature's toughness.`,
    );
    expect(
      renderOracleText(
        parseCard(wurm([{ kind: 'dealDamage', amount: 3, target: { kind: 'triggeringCreature' } }])),
      ),
    ).toBe(`${PREFIX}this creature deals 3 damage to that creature.`);
  });

  it('retains its other creature and is hand-authored only', () => {
    expect(TRIGGERING_CREATURE_CONDITIONS).toContain('selfBlocksOrIsBlockedByCreature');
    expect(MODEL_TRIGGER_CONDITIONS).not.toContain('selfBlocksOrIsBlockedByCreature');
    expect(violationsOf(wurm(DESTROY_AND_GAIN))).toEqual([]);
  });

  it('refuses the retained toughness on a trigger that retains no creature', () => {
    expect(violationsOf(wurm(DESTROY_AND_GAIN, 'selfAttacks')).length).toBeGreaterThan(0);
    expect(violationsOf(wurm(DESTROY_AND_GAIN, 'selfEnters'))).toContainEqual(
      expect.stringContaining('ILLEGAL_REFERENT_AMOUNT'),
    );
  });
});
