/**
 * Pareto 40B — CR-faithful DSL effect family for high-leverage `ability.activated`
 * and `token.create` clusters:
 * - `pareto40bActivatedAndBoardControl`: Licid creature-to-Aura transformations
 *   (all 12 classic Licids), opponents lose hexproof/indestructible until EOT
 *   (Shadowspear, Bonds of Mortality, The Fire Nation Drill), cant-be-regenerated
 *   opponent activations, lose-damage-prevention any-player activations, and named
 *   self-counter activations.
 * - `pareto40bTokenAndSpecialActions`: Lazotep Quarry Desert-sacrifice eternalize,
 *   named Aura-token copy attachment (The Dogronmaster), and compound token-plus-action
 *   effects.
 */
import { z } from 'zod';
import { formatManaCost, ManaCostSchema } from '../mana';
import { TargetSpecSchema } from '../targets';
import { defineEffectKind } from './family';

const noParams = () => [];

const PARETO40B_HAND_TARGETS = [
  'noTarget',
  'targetCreature',
  'targetCreatureYouControl',
  'targetPermanent',
  'targetCardInYourGraveyard',
] as const;

export const LicidBonusSchema = z.enum([
  'firstStrike',
  'mustBeBlockedByAll',
  'plusOnePlusOneArtifact',
  'fear',
  'regenerateG',
  'haste',
  'cantBlock',
  'cantAttack',
  'flying',
  'control',
  'upkeep1Damage',
  'tap2Damage',
]);

export type LicidBonus = z.infer<typeof LicidBonusSchema>;

function renderLicidLine(bonus: LicidBonus): string {
  switch (bonus) {
    case 'firstStrike':
      return 'Enchanted creature has first strike.';
    case 'mustBeBlockedByAll':
      return 'All creatures able to block enchanted creature do so.';
    case 'plusOnePlusOneArtifact':
      return 'Enchanted creature gets +1/+1 and is an artifact in addition to its other types.';
    case 'fear':
      return 'Enchanted creature has fear.';
    case 'regenerateG':
      return '{G}: Regenerate enchanted creature.';
    case 'haste':
      return 'Enchanted creature has haste.';
    case 'cantBlock':
      return "Enchanted creature can't block.";
    case 'cantAttack':
      return "Enchanted creature can't attack.";
    case 'flying':
      return 'Enchanted creature has flying.';
    case 'control':
      return 'You control enchanted creature.';
    case 'upkeep1Damage':
      return "At the beginning of the upkeep of enchanted creature's controller, this creature deals 1 damage to that player.";
    case 'tap2Damage':
      return "Whenever enchanted creature becomes tapped, this creature deals 2 damage to that creature's controller.";
  }
}

export const pareto40bActivatedAndTokensFamily = [
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto40bActivatedAndBoardControl'),
      mode: z.enum([
        'licidBecomeAura',
        'opponentsLoseHexproofAndIndestructibleUntilEot',
        'selfCantRegenerateOpponentsActivate',
        'selfLosePreventDamageAnyPlayerActivate',
        'putNamedCounterOnSelf',
      ]),
      target: TargetSpecSchema.optional(),
      endCost: ManaCostSchema.optional(),
      licidBonus: LicidBonusSchema.optional(),
      scopeKind: z.enum(['permanents', 'creatures']).optional(),
      counterName: z
        .string()
        .regex(/^[a-z]{1,20}$/u)
        .optional(),
      sourceNoun: z.enum(['creature', 'artifact', 'enchantment', 'Vehicle', 'permanent']).optional(),
    }),
    render(effect) {
      switch (effect.mode) {
        case 'licidBecomeAura': {
          const endStr = effect.endCost !== undefined ? formatManaCost(effect.endCost) : '{1}';
          const second = effect.licidBonus !== undefined ? `\n${renderLicidLine(effect.licidBonus)}` : '';
          return `This creature loses this ability and becomes an Aura enchantment with enchant creature. Attach it to target creature. You may pay ${endStr} to end this effect.${second}`;
        }
        case 'opponentsLoseHexproofAndIndestructibleUntilEot': {
          const subj = effect.scopeKind === 'creatures' ? 'Creatures' : 'Permanents';
          return `${subj} your opponents control lose hexproof and indestructible until end of turn.`;
        }
        case 'selfCantRegenerateOpponentsActivate':
          return "This creature can't be regenerated this turn. Only your opponents may activate this ability.";
        case 'selfLosePreventDamageAnyPlayerActivate':
          return 'Until end of turn, this creature loses "Prevent all damage that would be dealt to this creature." Any player may activate this ability.';
        case 'putNamedCounterOnSelf': {
          const noun =
            effect.sourceNoun === 'Vehicle' ? 'this Vehicle' : `this ${effect.sourceNoun ?? 'artifact'}`;
          return `Put a ${effect.counterName ?? 'charge'} counter on ${noun}.`;
        }
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: PARETO40B_HAND_TARGETS,
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto40bTokenAndSpecialActions'),
      mode: z.enum(['lazotepQuarryEternalizeDesert', 'createCopyOfNamedCardAttached']),
      target: TargetSpecSchema.optional(),
      cardName: z.string().min(1).max(60).optional(),
    }),
    render(effect) {
      switch (effect.mode) {
        case 'lazotepQuarryEternalizeDesert':
          return "Exile target creature card with mana value X from your graveyard. Create a token that's a copy of it, except it's a 4/4 black Zombie. Activate only as a sorcery.";
        case 'createCopyOfNamedCardAttached':
          return `create a token that's a copy of the card ${effect.cardName ?? 'Armadillo Cloak'} and attach it to that creature.`;
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: PARETO40B_HAND_TARGETS,
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
