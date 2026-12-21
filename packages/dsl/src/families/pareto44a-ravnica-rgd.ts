/**
 * General CR-faithful DSL effect family for Original Ravnica (`rav` Limited) closure
 * toward RGD block (`RAV`/`GPT`/`DIS`) completion.
 *
 * Keeps `CardEffectSchema` compact via one discriminated-mode effect kind
 * (`pareto44aRavnicaAction`) with verbatim MTG Oracle rendering (zero placeholder prose).
 */
import { z } from 'zod';
import { TargetSpecSchema } from '../targets';
import { defineEffectKind } from './family';

const noParams = () => [];

const PARETO44A_HAND_TARGETS = ['noTarget', 'targetCreature', 'targetPermanent'] as const;

export const pareto44aRavnicaRgdFamily = [
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto44aRavnicaAction'),
      mode: z.enum([
        'radianceProtectionFromChosenColor',
        'borosFuryShield',
        'preventAllCreatureDamageGainLife',
        'preventNextXDamageToYou',
        'radianceDestroyEnchantments',
        'sacrificeSelfUnlessReturnEnchantment',
        'becomeColorsOfChoiceUntilEot',
        'attachThisAuraToTargetCreature',
        'destroySixTargetCreatures',
        'eachPlayerPutsCardFromHandOnTopOfLibrary',
        'dealDamageToEachTappedCreatureAndEachPlayer',
        'dealTriggeringDamageToEachPlayer',
        'permanentsYouControlGainTapPingUntilEot',
        'flashConscription',
        'gainLifeEqualToTriggeringDamage',
        'radianceCantBlockUntilEot',
        'radianceDamageAndGainLife',
        'eachPlayerKeepsThreePermanentsSacrificesRest',
        'gazeOfTheGorgon',
        'masterWarcraft',
        'playersCantSearchLibrariesThisTurn',
        'putTopLibraryCardOnBottom',
        'tapTargetCreatureThenReturnSelfToHand',
        'putOrRemovePlagueCounterOnSelf',
        'plagueBoilerSacrificeAndDestroyNonlands',
        'exileTargetCreatureReturnAtNextEndStep',
        'induceParanoia',
        'rerouteActivatedAbility',
      ]),
      target: TargetSpecSchema,
      amount: z.int().min(1).max(20).optional(),
    }),
    render: (effect, ctx) => {
      switch (effect.mode) {
        case 'radianceProtectionFromChosenColor':
          return 'Radiance — Choose a color. Target creature and each other creature that shares a color with it gain protection from the chosen color until end of turn.';
        case 'borosFuryShield':
          return `Prevent all combat damage that would be dealt by target attacking or blocking creature this turn. If {R} was spent to cast this spell, ${ctx.cardName} deals damage to that creature's controller equal to the creature's power.`;
        case 'preventAllCreatureDamageGainLife':
          return 'Prevent all damage that would be dealt by creatures this turn. You gain life equal to the damage prevented this way.';
        case 'preventNextXDamageToYou':
          return 'Prevent the next X damage that would be dealt to you this turn.';
        case 'radianceDestroyEnchantments':
          return 'Radiance — Destroy target enchantment and each other enchantment that shares a color with it.';
        case 'sacrificeSelfUnlessReturnEnchantment':
          return "Sacrifice it unless you return an enchantment to its owner's hand.";
        case 'becomeColorsOfChoiceUntilEot':
          return 'Target creature becomes the color or colors of your choice until end of turn.';
        case 'attachThisAuraToTargetCreature':
          return 'Attach this Aura to target creature.';
        case 'destroySixTargetCreatures':
          return 'Destroy six target creatures.';
        case 'eachPlayerPutsCardFromHandOnTopOfLibrary':
          return 'Each player puts a card from their hand on top of their library.';
        case 'dealDamageToEachTappedCreatureAndEachPlayer':
          return `It deals ${String(effect.amount ?? 3)} damage to each tapped creature and each player.`;
        case 'dealTriggeringDamageToEachPlayer':
          return 'It deals that much damage to each player.';
        case 'permanentsYouControlGainTapPingUntilEot':
          return 'Until end of turn, permanents you control gain "{T}: This permanent deals 1 damage to any target."';
        case 'flashConscription':
          return 'Untap target creature and gain control of it until end of turn. That creature gains haste until end of turn. If {W} was spent to cast this spell, the creature gains "Whenever this creature deals combat damage, you gain that much life" until end of turn.';
        case 'gainLifeEqualToTriggeringDamage':
          return 'You gain that much life.';
        case 'radianceCantBlockUntilEot':
          return 'Radiance — Until end of turn, target creature and each other creature that shares a color with it gain "This creature can\'t block."';
        case 'radianceDamageAndGainLife':
          return `Radiance — ${ctx.cardName} deals X damage to target creature and each other creature that shares a color with it. You gain life equal to the damage dealt this way.`;
        case 'eachPlayerKeepsThreePermanentsSacrificesRest':
          return 'Each player chooses three permanents they control, then sacrifices the rest.';
        case 'gazeOfTheGorgon':
          return "Regenerate target creature. At this turn's next end of combat, destroy all creatures that blocked or were blocked by it this turn.";
        case 'masterWarcraft':
          return 'You choose which creatures attack this turn.\nYou choose which creatures block this turn and how those creatures block.';
        case 'playersCantSearchLibrariesThisTurn':
          return "Players can't search libraries this turn.";
        case 'putTopLibraryCardOnBottom':
          return 'Put the top card of your library on the bottom of your library.';
        case 'tapTargetCreatureThenReturnSelfToHand':
          return "Tap target creature, then return this artifact to its owner's hand.";
        case 'putOrRemovePlagueCounterOnSelf':
          return 'Put a plague counter on this artifact or remove a plague counter from it.';
        case 'plagueBoilerSacrificeAndDestroyNonlands':
          return 'Sacrifice it. If you do, destroy all nonland permanents.';
        case 'exileTargetCreatureReturnAtNextEndStep':
          return "Exile target creature. Return the exiled card to the battlefield under its owner's control at the beginning of the next end step.";
        case 'induceParanoia':
          return "Counter target spell. If {B} was spent to cast this spell, that spell's controller mills X cards, where X is the spell's mana value.";
        case 'rerouteActivatedAbility':
          return "Change the target of target activated ability with a single target. (Mana abilities can't be targeted.)";
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: PARETO44A_HAND_TARGETS,
      checkParams: noParams,
    },
    listings: { targetCount: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
