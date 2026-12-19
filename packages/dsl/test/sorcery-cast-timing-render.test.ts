import { describe, expect, it } from 'vitest';
import { AbilitySchema, renderAbility } from '../src';

const ability = (flags: object) =>
  AbilitySchema.parse({
    kind: 'activated',
    cost: { mana: { generic: 3 }, tapSelf: true },
    effects: [{ kind: 'gainLife', amount: 2, target: { kind: 'noTarget' } }],
    ...flags,
  });

describe('cast-this-turn activation timing', () => {
  it('prints the sorcery timing with the instant-or-sorcery restriction in one sentence', () => {
    expect(
      renderAbility(
        ability({ activateOnlyAsSorcery: true, instantOrSorceryCastThisTurn: true }),
        'Hall of Oracles',
        'artifact',
      ),
    ).toBe(
      "{3}, {T}: You gain 2 life. Activate only as a sorcery and only if you've cast an instant or sorcery spell this turn.",
    );
  });

  it('keeps each timing alone on its existing sentence', () => {
    expect(renderAbility(ability({ activateOnlyAsSorcery: true }), 'Probe', 'artifact')).toBe(
      '{3}, {T}: You gain 2 life. Activate only as a sorcery.',
    );
    expect(renderAbility(ability({ instantOrSorceryCastThisTurn: true }), 'Probe', 'artifact')).toBe(
      "{3}, {T}: You gain 2 life. Activate only if you've cast an instant or sorcery spell this turn.",
    );
    expect(renderAbility(ability({}), 'Probe', 'artifact')).toBe('{3}, {T}: You gain 2 life.');
  });
});
