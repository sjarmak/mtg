import { AbilitySchema, renderAbility } from '@mtg/dsl';
import { describe, expect, it } from 'vitest';

const awakener = (overrides: object = {}) =>
  AbilitySchema.parse({
    kind: 'activated',
    cost: {
      mana: { generic: 2, B: 1 },
      sacrificeMatching: { count: 1, filter: { cardTypes: ['creature'] }, excludeSource: true },
    },
    effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
    transformSelf: true,
    activateOnlyOnceEachTurn: true,
    ...overrides,
  });

describe('a self-transform that draws first', () => {
  it('prints the draw before the transform and keeps the restriction', () => {
    expect(renderAbility(awakener(), 'Ecstatic Awakener')).toBe(
      '{2}{B}, Sacrifice another creature: Draw a card, then transform this creature. Activate only once each turn.',
    );
  });

  it('prints the count and omits an absent restriction', () => {
    const rendered = renderAbility(
      awakener({
        activateOnlyOnceEachTurn: undefined,
        effects: [{ kind: 'drawCards', count: 2, target: { kind: 'noTarget' } }],
      }),
      'Ecstatic Awakener',
    );
    expect(rendered).toBe(
      '{2}{B}, Sacrifice another creature: Draw two cards, then transform this creature.',
    );
  });

  it('leaves the empty-effect transform unchanged', () => {
    expect(
      renderAbility(awakener({ effects: [], activateOnlyOnceEachTurn: undefined }), 'Ecstatic Awakener'),
    ).toBe('{2}{B}, Sacrifice another creature: Transform this creature.');
  });

  it('prints the restriction on an empty-effect transform that carries one', () => {
    expect(
      renderAbility(
        awakener({
          effects: [],
          cost: { mana: { generic: 0 }, discard: 1 },
        }),
        'Heir of Falkenrath',
      ),
    ).toBe('Discard a card: Transform this creature. Activate only once each turn.');
  });

  it('does not print a draw that another player makes', () => {
    const rendered = renderAbility(
      awakener({ effects: [{ kind: 'drawCards', count: 1, target: { kind: 'targetPlayer' } }] }),
      'Ecstatic Awakener',
    );
    expect(rendered).toBe('{2}{B}, Sacrifice another creature: Transform this creature.');
  });
});

describe('an upkeep self-transform the controller may decline', () => {
  const trigger = (overrides: object = {}) =>
    AbilitySchema.parse({
      kind: 'triggered',
      condition: 'beginningOfYourUpkeep',
      optional: true,
      transformSelf: true,
      effects: [],
      ...overrides,
    });

  it('prints the optional transform', () => {
    expect(renderAbility(trigger(), 'Cloistered Youth')).toBe(
      'At the beginning of your upkeep, you may transform this creature.',
    );
  });

  it('keeps the werewolf trigger and an unrelated optional trigger unchanged', () => {
    expect(
      renderAbility(
        trigger({ condition: 'beginningOfEachPlayersUpkeep', optional: undefined, lastTurnSpells: 'none' }),
        'Werewolf',
      ),
    ).toBe('At the beginning of each upkeep, if no spells were cast last turn, transform this creature.');
    expect(renderAbility(trigger({ optional: undefined }), 'Cloistered Youth')).not.toContain('you may');
  });

  it('prints the paid optional transform and keeps the unpaid one unchanged', () => {
    const paid = trigger({
      optionalControllerPayment: { cost: { generic: 2, W: 0, U: 0, B: 2, R: 0, G: 0, hasX: false } },
    });
    expect(renderAbility(paid, 'Screeching Bat')).toBe(
      'At the beginning of your upkeep, you may pay {2}{B}{B}. If you do, transform this creature.',
    );
    expect(renderAbility(trigger(), 'Cloistered Youth')).toBe(
      'At the beginning of your upkeep, you may transform this creature.',
    );
  });
});
