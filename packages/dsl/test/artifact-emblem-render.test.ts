import { describe, expect, it } from 'vitest';
import { CardEffectSchema, renderEffect } from '../src';

const SENTENCE =
  "Put three +1/+1 counters on target artifact you control. If it's not a creature, it becomes a 0/0 Robot artifact creature.";

const ORACLE_ULTIMATE =
  'You get an emblem with "At the beginning of combat on your turn, put three +1/+1 counters on target artifact you control. If it\'s not a creature, it becomes a 0/0 Robot artifact creature."';

describe('the Tezzeret artifact animation rows', () => {
  it('prints the fixed effect with no in-addition wording', () => {
    const effect = CardEffectSchema.parse({
      kind: 'putThreeCountersAndAnimateArtifact',
      target: { kind: 'targetArtifactYouControl' },
    });
    expect(renderEffect(effect, 'Probe')).toBe(SENTENCE);
    expect(renderEffect(effect, 'Probe')).not.toContain('in addition');
  });

  it('prints the emblem that carries it at the beginning of combat, and the mana emblem as before', () => {
    const animation = CardEffectSchema.parse({
      kind: 'createEmblem',
      emblem: { name: 'Machine Legacy', beginCombatArtifactAnimation: true },
    });
    expect(renderEffect(animation, 'Probe')).toBe(ORACLE_ULTIMATE);
    const mana = CardEffectSchema.parse({
      kind: 'createEmblem',
      emblem: {
        name: 'Swamp Legacy',
        grantsManaAbility: {
          filter: { cardTypes: ['land'], subtypes: ['Swamp'] },
          produces: ['B'],
          amount: 4,
        },
      },
    });
    expect(renderEffect(mana, 'Probe')).toBe(
      'You get an emblem with "Swamps you control have \'{T}: Add {B}{B}{B}{B}.\'"',
    );
  });

  it('prints the fixed 0 untap effect and the target-artifact-you-control phrase', () => {
    const untap = CardEffectSchema.parse({
      kind: 'untapArtifactOrCreatureAndCounterIfArtifactCreature',
      target: { kind: 'targetPermanent', filter: { cardTypes: ['artifact', 'creature'] } },
    });
    expect(renderEffect(untap, 'Probe')).toBe(
      "Untap target artifact or creature. If it's an artifact creature, put a +1/+1 counter on it.",
    );
    const destroy = CardEffectSchema.parse({
      kind: 'destroyPermanent',
      target: { kind: 'targetArtifactYouControl' },
    });
    expect(renderEffect(destroy, 'Probe')).toBe('Destroy target artifact you control.');
  });

  it('names the planeswalker itself when it puts a loyalty counter on itself, and nothing else', () => {
    const loyalty = CardEffectSchema.parse({
      kind: 'putCounters',
      counter: 'loyalty',
      count: 1,
      target: { kind: 'selfPermanent' },
    });
    expect(renderEffect(loyalty, 'Tezzeret', undefined, 'planeswalker')).toContain('on Tezzeret.');
    expect(renderEffect(loyalty, 'Tezzeret')).not.toContain('on Tezzeret.');
    expect(renderEffect(loyalty, 'Tezzeret', undefined, 'artifact')).not.toContain('on Tezzeret.');
    const plusOne = CardEffectSchema.parse({
      kind: 'putCounters',
      counter: 'plusOnePlusOne',
      count: 1,
      target: { kind: 'selfPermanent' },
    });
    expect(renderEffect(plusOne, 'Tezzeret', undefined, 'planeswalker')).not.toContain('on Tezzeret.');
    const scoped = CardEffectSchema.parse({
      kind: 'putCounters',
      counter: 'loyalty',
      count: 1,
      scope: 'creaturesThatPlayerControls',
      target: { kind: 'selfPermanent' },
    });
    expect(renderEffect(scoped, 'Tezzeret', undefined, 'planeswalker')).not.toContain('Tezzeret');
  });
});
