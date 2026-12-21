/**
 * Pareto 40C — CR-faithful DSL effect family closing near-100% Limited/Constructed
 * sets (`wwk` 100%, `kld-aer` non-Inventions, Pinned `chooseCreatureType` enchantments):
 * - `pareto40cStaticAndReplacement`: Death's Shadow (-X/-X = life), Omnath (keep green
 *   mana + P/T per unspent {G}), Quest for Renewal (counter-gated untap on opponents'
 *   untap steps), Metallic Mimic (chosen type + additional +1/+1 counter ETB), Shared
 *   Triumph / Steely Resolve / Radiant Destiny (chosen-type stat/keyword static lords),
 *   Midnight Oil (hand size / draw-remove counters / discard life loss), Metalwork
 *   Colossus (noncreature artifact MV affinity & graveyard sac-2-return).
 * - `pareto40cSpellAndTriggerActions`: Treasure Hunt, Mire's Toll, Urge to Feed,
 *   Feral Contest, Admonition Angel (linked Landfall exile), Voyager Drake / Marshal's
 *   Anthem (Multikicker X targets), Indomitable Creativity (Polymorph X), and Dark
 *   Intimations.
 */
import { z } from 'zod';
import { TargetSpecSchema } from '../targets';
import { numberWord } from '../text-util';
import { SUBTYPE_PATTERN } from '../vocabulary';
import { defineEffectKind } from './family';

const noParams = () => [];

const PARETO40C_HAND_TARGETS = [
  'noTarget',
  'targetCreature',
  'targetCreatureYouControl',
  'targetPermanent',
  'targetPlayer',
  'targetCardInYourGraveyard',
] as const;

export const pareto40cSetClosureFamily = [
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto40cStaticAndReplacement'),
      mode: z.enum([
        'deathsShadowMinusLife',
        'omnathKeepGreenMana',
        'omnathPtPerGreenMana',
        'questForRenewalUntapOpponents',
        'chosenTypeInAdditionOnSelf',
        'chosenTypeOtherControlledEntersCounter',
        'allChosenTypeBonus',
        'allChosenTypeShroud',
        'controlledChosenTypeBonusAndBlessingVigilance',
        'midnightOilDrawAndRemoveCounters',
        'midnightOilMaxHandSize',
        'midnightOilDiscardLoseLife',
        'metalworkColossusAffinity',
        'metalworkColossusGyReturn',
      ]),
      threshold: z.int().min(1).max(20).optional(),
      amount: z.int().min(1).max(20).optional(),
      counterName: z
        .string()
        .regex(/^[a-z]{1,20}$/u)
        .optional(),
      cardName: z.string().min(1).max(60).optional(),
    }),
    render(effect) {
      switch (effect.mode) {
        case 'deathsShadowMinusLife':
          return 'This creature gets -X/-X, where X is your life total.';
        case 'omnathKeepGreenMana':
          return "You don't lose unspent green mana as steps and phases end.";
        case 'omnathPtPerGreenMana':
          return `${effect.cardName ?? 'This creature'} gets +1/+1 for each unspent green mana you have.`;
        case 'questForRenewalUntapOpponents':
          return `As long as there are ${numberWord(effect.threshold ?? 4)} or more ${effect.counterName ?? 'quest'} counters on this enchantment, untap all creatures you control during each other player's untap step.`;
        case 'chosenTypeInAdditionOnSelf':
          return 'This creature is the chosen type in addition to its other types.';
        case 'chosenTypeOtherControlledEntersCounter':
          return 'Each other creature you control of the chosen type enters with an additional +1/+1 counter on it.';
        case 'allChosenTypeBonus':
          return 'Creatures of the chosen type get +1/+1.';
        case 'allChosenTypeShroud':
          return 'Creatures of the chosen type have shroud.';
        case 'controlledChosenTypeBonusAndBlessingVigilance':
          return "Creatures you control of the chosen type get +1/+1. As long as you have the city's blessing, they also have vigilance.";
        case 'midnightOilDrawAndRemoveCounters':
          return `draw an additional card and remove ${numberWord(effect.amount ?? 2)} ${effect.counterName ?? 'hour'} counters from this enchantment.`;
        case 'midnightOilMaxHandSize':
          return `Your maximum hand size is equal to the number of ${effect.counterName ?? 'hour'} counters on this enchantment.`;
        case 'midnightOilDiscardLoseLife':
          return `you lose ${String(effect.amount ?? 1)} life.`;
        case 'metalworkColossusAffinity':
          return 'This spell costs {X} less to cast, where X is the total mana value of noncreature artifacts you control.';
        case 'metalworkColossusGyReturn':
          return 'Return this card from your graveyard to your hand.';
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: PARETO40C_HAND_TARGETS,
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto40cSpellAndTriggerActions'),
      mode: z.enum([
        'revealUntilNonlandPutAllInHand',
        'revealHandScaledBySubtypesChooseDiscard',
        'debuffAndTapAnySubtypesForCounters',
        'putCounterAndForceOtherTargetBlock',
        'admonitionAngelExileLandfall',
        'admonitionAngelReturnLinked',
        'voyagerDrakeMultikickerFlying',
        'marshalsAnthemMultikickerReanimate',
        'indomitableCreativityPolymorph',
        'darkIntimationsSpell',
        'darkIntimationsGyBolasBonus',
      ]),
      target: TargetSpecSchema.optional(),
      secondTarget: TargetSpecSchema.optional(),
      subtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      powerDelta: z.int().min(-20).max(20).optional(),
      toughnessDelta: z.int().min(-20).max(20).optional(),
      may: z.literal(true).optional(),
    }),
    listings: { targetCount: true, anyNumberTarget: true },
    render(effect) {
      switch (effect.mode) {
        case 'revealUntilNonlandPutAllInHand':
          return 'Reveal cards from the top of your library until you reveal a nonland card, then put all cards revealed this way into your hand.';
        case 'revealHandScaledBySubtypesChooseDiscard': {
          const sub = effect.subtype ?? 'Swamp';
          return `Target player reveals a number of cards from their hand equal to the number of ${sub}s you control. You choose one of them. That player discards that card.`;
        }
        case 'debuffAndTapAnySubtypesForCounters': {
          const p = effect.powerDelta ?? -3;
          const t = effect.toughnessDelta ?? -3;
          const sub = effect.subtype ?? 'Vampire';
          return `Target creature gets ${String(p)}/${String(t)} until end of turn. You may tap any number of untapped ${sub} creatures you control. If you do, put a +1/+1 counter on each of those ${sub}s.`;
        }
        case 'putCounterAndForceOtherTargetBlock':
          return 'Put a +1/+1 counter on target creature you control. Another target creature blocks it this turn if able.';
        case 'admonitionAngelExileLandfall':
          return 'you may exile target nonland permanent other than this creature.';
        case 'admonitionAngelReturnLinked':
          return "return all cards exiled with it to the battlefield under their owners' control.";
        case 'voyagerDrakeMultikickerFlying':
          return 'up to X target creatures gain flying until end of turn, where X is the number of times this creature was kicked.';
        case 'marshalsAnthemMultikickerReanimate':
          return 'return up to X target creature cards from your graveyard to the battlefield, where X is the number of times this enchantment was kicked.';
        case 'indomitableCreativityPolymorph':
          return 'Destroy X target artifacts and/or creatures. For each permanent destroyed this way, its controller reveals cards from the top of their library until an artifact or creature card is revealed and exiles that card. Those players put the exiled cards onto the battlefield, then shuffle.';
        case 'darkIntimationsSpell':
          return 'Each opponent sacrifices a creature or planeswalker of their choice, then discards a card. You return a creature or planeswalker card from your graveyard to your hand, then draw a card.';
        case 'darkIntimationsGyBolasBonus':
          return 'exile this card from your graveyard. That planeswalker enters with an additional loyalty counter on it.';
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: PARETO40C_HAND_TARGETS,
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
