/**
 * The targeting mode that names the ability's own source: "this creature".
 *
 * `TARGET_KINDS` gained `selfCreature` because Fiery Hellhound ("{R}: This
 * creature gets +1/+0 until end of turn.") and Griffin Protector ("Whenever
 * Griffin Protector attacks, this creature gets +1/+1 until end of turn.")
 * print the identical CR 115.6a self-reference on an activated ability and a
 * triggered one respectively, and neither is a CR 115 target: an object that
 * refers to itself is not targeting itself. `triggeringCreature` already
 * proved the pattern — a referent retained outside `StackEntry.targets` — for
 * a kind filled from the *event* that triggered the ability. This kind fills
 * from the ability's own `sourceOid` instead, a fact every ability on the
 * stack carries whether a trigger put it there or a player activated it, so
 * it needs one permission rather than one per condition: the printed card is
 * a creature (`checkSourceReferentTarget`, `validate/abilities.ts`).
 */
import { describe, expect, it } from 'vitest';
import type { AbilityInput, CardInput, TargetKind } from '../src/index';
import {
  HAND_AUTHORED_TARGETS,
  legalTargetsFor,
  MODEL_TARGET_KINDS,
  renderEffect,
  renderOracleText,
  restrictionFitsTargetKind,
  safeParseCard,
  TARGET_KINDS,
  validateCard,
} from '../src/index';
import { parseCard } from '../src/parse';
import { targetKindsCanCollide } from '../src/targets';

const SELF_CREATURE: TargetKind = 'selfCreature';

/** "{R}: This creature gets +1/+0 until end of turn." — Fiery Hellhound (M11). */
const ACTIVATED_SELF_PUMP: AbilityInput = {
  kind: 'activated',
  cost: { mana: { R: 1 }, tapSelf: false },
  effects: [{ kind: 'pumpUntilEndOfTurn', power: 1, toughness: 0, target: { kind: SELF_CREATURE } }],
};

/**
 * "Whenever CARDNAME attacks, this creature gets +1/+1 until end of turn." —
 * Griffin Protector's shape (M13), on the `selfAttacks` condition every other
 * attack trigger in this test suite already uses.
 */
const TRIGGERED_SELF_PUMP: AbilityInput = {
  kind: 'triggered',
  condition: 'selfAttacks',
  effects: [{ kind: 'pumpUntilEndOfTurn', power: 1, toughness: 1, target: { kind: SELF_CREATURE } }],
};

function creatureInput(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    kind: 'creature',
    id: 'xmp-selfcreature-probe',
    name: 'Probe Bear',
    rarity: 'common',
    set: { code: 'XMP', collectorNumber: 1 },
    manaCost: { generic: 1, R: 1 },
    colors: ['R'],
    subtypes: ['Bear'],
    keywords: [],
    abilities: [],
    power: 2,
    toughness: 2,
    ...overrides,
  };
}

function artifactInput(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    kind: 'artifact',
    id: 'xmp-selfcreature-relic',
    name: 'Probe Relic',
    rarity: 'common',
    set: { code: 'XMP', collectorNumber: 2 },
    manaCost: { generic: 2 },
    abilities: [],
    ...overrides,
  };
}

function instantInput(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    kind: 'instant',
    id: 'xmp-selfcreature-bolt',
    name: 'Probe Bolt',
    rarity: 'common',
    set: { code: 'XMP', collectorNumber: 3 },
    manaCost: { generic: 1, R: 1 },
    colors: ['R'],
    effects: [],
    ...overrides,
  };
}

describe("the targeting mode that names the ability's own source", () => {
  it('retains it after a plain creature entry or death without changing other damage references', () => {
    for (const condition of ['selfEnters', 'selfDies'] as const)
      for (const kind of ['anyTarget', 'targetCreature'] as const)
        for (const amount of [1, 3]) {
          const ability: AbilityInput = {
            kind: 'triggered',
            condition,
            printedSourceReference: 'thisCreature',
            effects: [{ kind: 'dealDamage', amount, target: { kind } }],
          };
          const event = condition === 'selfEnters' ? 'enters' : 'dies';
          const target = kind === 'anyTarget' ? 'any target' : 'target creature';
          const render = (value: AbilityInput) =>
            renderOracleText(parseCard(creatureInput({ abilities: [value] }) as CardInput));
          expect(render(ability)).toBe(
            `When this creature ${event}, it deals ${String(amount)} damage to ${target}.`,
          );
          expect(render({ ...ability, condition: 'selfAttacks' })).toBe(
            `Whenever this creature attacks, this creature deals ${String(amount)} damage to ${target}.`,
          );
          expect(render({ ...ability, optional: true })).toBe(
            `When this creature ${event}, you may have it deal ${String(amount)} damage to ${target}.`,
          );
          expect(
            render({
              ...ability,
              effects: [{ kind: 'dealDamage', amount, target: { kind: 'targetPlayer' } }],
            }),
          ).toBe(
            `When this creature ${event}, this creature deals ${String(amount)} damage to target player.`,
          );
        }
  });

  it('renders a creature self-return without changing artifact returns or counter recipients', () => {
    const effect = { kind: 'returnToHand', target: { kind: 'selfPermanent' } } as const;
    expect(renderEffect(effect, 'Probe Bear', undefined, 'creature')).toBe(
      "Return this creature to its owner's hand.",
    );
    expect(renderEffect(effect, 'Probe Relic', undefined, 'artifact')).toBe(
      "Return this permanent to its owner's hand.",
    );
    expect(
      renderEffect(
        { kind: 'putCounters', counter: 'plusOnePlusOne', count: 1, target: { kind: 'selfPermanent' } },
        'Probe Bear',
        undefined,
        'creature',
      ),
    ).toBe('Put a +1/+1 counter on this permanent.');
  });

  it('uses it for unconditional literal attack pumps but retains conditional and named-source wording', () => {
    for (const [power, toughness] of [
      [0, 2],
      [2, 0],
      [1, 1],
      [3, -3],
    ] as const) {
      const ability: AbilityInput = {
        kind: 'triggered',
        condition: 'selfAttacks',
        printedSourceReference: 'thisCreature',
        effects: [{ kind: 'pumpUntilEndOfTurn', power, toughness, target: { kind: SELF_CREATURE } }],
      };
      const sign = (n: number) => (n >= 0 ? `+${String(n)}` : String(n));
      expect(renderOracleText(parseCard(creatureInput({ abilities: [ability] }) as CardInput))).toBe(
        `Whenever this creature attacks, it gets ${sign(power)}/${sign(toughness)} until end of turn.`,
      );
      const conditional: AbilityInput = {
        ...ability,
        interveningIf: {
          kind: 'countComparison',
          count: {
            kind: 'filteredCount',
            zone: 'battlefield',
            whose: 'you',
            filter: { subtypes: ['Dinosaur'] },
          },
          comparison: 'GE',
          threshold: 1,
        },
      };
      expect(renderOracleText(parseCard(creatureInput({ abilities: [conditional] }) as CardInput))).toBe(
        `Whenever this creature attacks, if you control a Dinosaur, this creature gets ${sign(power)}/${sign(toughness)} until end of turn.`,
      );
    }
  });

  it('is a kind the engine knows and the generator may not choose', () => {
    expect(TARGET_KINDS).toContain(SELF_CREATURE);
    expect([...MODEL_TARGET_KINDS]).not.toContain(SELF_CREATURE);
  });

  it('is hand-authored on pumpUntilEndOfTurn, the only row it answers', () => {
    expect(HAND_AUTHORED_TARGETS['pumpUntilEndOfTurn']).toContain(SELF_CREATURE);
    expect(HAND_AUTHORED_TARGETS['untapPermanent']).toContain(SELF_CREATURE);
    expect(legalTargetsFor('pumpUntilEndOfTurn')).toContain(SELF_CREATURE);
    expect(legalTargetsFor('untapPermanent')).toContain(SELF_CREATURE);
  });

  it('is legal on both an activated and a triggered ability of a creature card', () => {
    const activated = parseCard(creatureInput({ abilities: [ACTIVATED_SELF_PUMP] }) as CardInput);
    expect(validateCard(activated)).toEqual([]);

    const triggered = parseCard(
      creatureInput({ id: 'xmp-selfcreature-probe-2', abilities: [TRIGGERED_SELF_PUMP] }) as CardInput,
    );
    expect(validateCard(triggered)).toEqual([]);
  });

  it('prints "this creature", the fixed phrase Fiery Hellhound and Griffin Protector both use', () => {
    const activated = parseCard(creatureInput({ abilities: [ACTIVATED_SELF_PUMP] }) as CardInput);
    expect(renderOracleText(activated)).toBe('{R}: This creature gets +1/+0 until end of turn.');

    const triggered = parseCard(
      creatureInput({
        id: 'xmp-selfcreature-probe-2',
        name: 'Probe Griffin',
        abilities: [TRIGGERED_SELF_PUMP],
      }) as CardInput,
    );
    expect(renderOracleText(triggered)).toBe(
      'Whenever Probe Griffin attacks, this creature gets +1/+1 until end of turn.',
    );
  });

  it('is refused on a card that is not a creature, activated or triggered alike', () => {
    const activatedOnRelic = safeParseCard(artifactInput({ abilities: [ACTIVATED_SELF_PUMP] }));
    expect(activatedOnRelic.ok).toBe(false);
    if (activatedOnRelic.ok) return;
    expect(activatedOnRelic.violations.map((found) => found.code)).toContain('ABILITY_ILLEGAL_ON_CARD_TYPE');

    const triggeredOnRelic = safeParseCard(
      artifactInput({ id: 'xmp-selfcreature-relic-2', abilities: [TRIGGERED_SELF_PUMP] }),
    );
    expect(triggeredOnRelic.ok).toBe(false);
    if (triggeredOnRelic.ok) return;
    expect(triggeredOnRelic.violations.map((found) => found.code)).toContain('ABILITY_ILLEGAL_ON_CARD_TYPE');
  });

  it('is refused on a spell, which has no source body for "this creature" to name', () => {
    const result = safeParseCard(
      instantInput({
        effects: [{ kind: 'pumpUntilEndOfTurn', power: 1, toughness: 0, target: { kind: SELF_CREATURE } }],
      }),
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.violations.map((found) => found.code)).toContain('ILLEGAL_TARGET_FOR_EFFECT');
  });

  it('carries no target restriction and collides with nothing, the footing triggeringCreature has too', () => {
    expect(restrictionFitsTargetKind(SELF_CREATURE)).toBe(false);
    expect(targetKindsCanCollide(SELF_CREATURE, 'targetCreature')).toBe(false);
    expect(targetKindsCanCollide(SELF_CREATURE, SELF_CREATURE)).toBe(false);
  });
});
