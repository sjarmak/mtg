/**
 * Pareto 41B — CR-faithful DSL effect family for Commander & Cube
 * `token.create`, `ability.activated`, `Replicate`, `Undaunted`, and `Dash`
 * blockers:
 * - `pareto41bActivatedAction`: Sisters of Stone Death, Bloodletter Quill,
 *   Akiri, Fearless Voyager, Gwafa Hazid, Profiteer, Rubinia Soulsinger,
 *   Chainer, Dementia Master, Marath, Will of the Wild, and generic self counter
 *   removal activations.
 * - `pareto41bManaAction`: Selvala, Heart of the Wilds & Faeburrow Elder CR 605
 *   mana abilities (`listings: { mana: true }`).
 * - `pareto41bTokenAndSpellAction`: Thunderheads (Replicate Weird w/ delayed
 *   exile), Mimeofacture, Siege of Towers, Mists of Lórien, Divergent
 *   Transformations (Undaunted), Flamerush Rider (Dash attack token copy w/
 *   end-of-combat exile), Chainer Nightmare LTB exile, and Mazemind Tome.
 */
import { z } from 'zod';
import { CounterKindSchema } from '../counters';
import { TargetSpecSchema } from '../targets';
import { defineEffectKind } from './family';

const noParams = () => [];

const PARETO41B_HAND_TARGETS = [
  'noTarget',
  'anyTarget',
  'targetCreature',
  'targetCreatureYouDontControl',
  'targetCardInAGraveyard',
  'targetPermanent',
  'targetPermanentOpponentControls',
] as const;

function shortCommaName(cardName: string): string {
  const comma = cardName.indexOf(',');
  return comma > 0 ? cardName.slice(0, comma) : cardName;
}

export const pareto41bTokensAbilitiesFamily = [
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto41bActivatedAction'),
      mode: z.enum([
        'bloodQuillDrawAndLoseLife',
        'removeSelfCounter',
        'sistersMustBlock',
        'sistersExileBlocker',
        'sistersReturnExiled',
        'akiriUnattachEquipment',
        'gwafaBriberyCounter',
        'chainerReanimateNightmare',
        'rubiniaStealCreature',
        'marathCounters',
        'marathDamage',
        'marathToken',
      ]),
      target: TargetSpecSchema.optional(),
      counter: CounterKindSchema.optional(),
      sourceNoun: z.enum(['creature', 'artifact', 'enchantment']).optional(),
    }),
    render(effect, ctx) {
      const short = shortCommaName(ctx.cardName);
      switch (effect.mode) {
        case 'bloodQuillDrawAndLoseLife':
          return 'Draw a card, then you lose 1 life for each blood counter on this artifact.';
        case 'removeSelfCounter':
          return `Remove a ${effect.counter ?? 'blood'} counter from this ${effect.sourceNoun ?? 'artifact'}.`;
        case 'sistersMustBlock':
          return `Target creature blocks ${ctx.cardName} this turn if able.`;
        case 'sistersExileBlocker':
          return `Exile target creature blocking or blocked by ${ctx.cardName}.`;
        case 'sistersReturnExiled':
          return `Put a creature card exiled with ${ctx.cardName} onto the battlefield under your control.`;
        case 'akiriUnattachEquipment':
          return 'You may unattach an Equipment from a creature you control. If you do, tap that creature and it gains indestructible until end of turn.';
        case 'gwafaBriberyCounter':
          return "Put a bribery counter on target creature you don't control. Its controller draws a card.";
        case 'chainerReanimateNightmare':
          return 'Put target creature card from a graveyard onto the battlefield under your control. That creature is black and is a Nightmare in addition to its other creature types.';
        case 'rubiniaStealCreature':
          return `Gain control of target creature for as long as you control ${ctx.cardName} and ${ctx.cardName} remains tapped.`;
        case 'marathCounters':
          return "Put X +1/+1 counters on target creature. X can't be 0.";
        case 'marathDamage':
          return `${short} deals X damage to any target. X can't be 0.`;
        case 'marathToken':
          return "Create an X/X green Elemental creature token. X can't be 0.";
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: PARETO41B_HAND_TARGETS,
      checkParams: noParams,
    },
    listings: { targetCount: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto41bManaAction'),
      mode: z.enum(['selvalaAddMana', 'faeburrowAddMana']),
    }),
    render(effect) {
      switch (effect.mode) {
        case 'selvalaAddMana':
          return 'Add X mana in any combination of colors, where X is the greatest power among creatures you control.';
        case 'faeburrowAddMana':
          return 'For each color among permanents you control, add one mana of that color.';
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['noTarget'],
      checkParams: noParams,
    },
    listings: { mana: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto41bTokenAndSpellAction'),
      mode: z.enum([
        'thunderheadsWeirdToken',
        'mimeofactureSearchCopy',
        'siegeOfTowersAnimateMountain',
        'mistsOfLorienBounce',
        'divergentTransformationsExileReveal',
        'flamerushRiderAttackCopy',
        'chainerLtbExileNightmares',
        'mazemindExileAndGainLife',
      ]),
      target: TargetSpecSchema.optional(),
    }),
    render(effect) {
      switch (effect.mode) {
        case 'thunderheadsWeirdToken':
          return 'Create a 3/3 blue Weird creature token with defender and flying. Exile it at the beginning of the next end step.';
        case 'mimeofactureSearchCopy':
          return "Choose target permanent an opponent controls. Search that player's library for a card with the same name and put it onto the battlefield under your control. Then that player shuffles.";
        case 'siegeOfTowersAnimateMountain':
          return "Target Mountain becomes a 3/1 creature. It's still a land.";
        case 'mistsOfLorienBounce':
          return "Return target nonland permanent and each other nonland permanent with the same mana value as that permanent to their owners' hands.";
        case 'divergentTransformationsExileReveal':
          return 'Exile two target creatures. For each of those creatures, its controller reveals cards from the top of their library until they reveal a creature card, puts that card onto the battlefield, then shuffles the rest into their library.';
        case 'flamerushRiderAttackCopy':
          return "create a token that's a copy of another target attacking creature and that's tapped and attacking. Exile the token at end of combat.";
        case 'chainerLtbExileNightmares':
          return 'exile all Nightmares.';
        case 'mazemindExileAndGainLife':
          return 'exile it. If you do, you gain 4 life.';
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: PARETO41B_HAND_TARGETS,
      checkParams: noParams,
    },
    listings: { targetCount: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
