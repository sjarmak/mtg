/**
 * General CR-faithful DSL effect family for MTGO Vintage / Holiday Cube (`vintage-cube-2026-12`)
 * Pareto 44B closure clusters.
 *
 * Keeps `CardEffectSchema` compact via one discriminated-mode effect kind (`pareto44bVintageCubeAction`)
 * with exact MTG Oracle rendering (zero placeholder prose or raw enum names) and full targeting rules.
 */
import { z } from 'zod';
import { TargetFilterSchema, TargetSpecSchema } from '../targets';
import { defineEffectKind } from './family';

const noParams = () => [];

const PARETO44B_HAND_TARGETS = [
  'noTarget',
  'anyTarget',
  'targetPlayer',
  'targetOpponent',
  'targetCreature',
  'targetCreatureYouControl',
  'targetCreatureYouDontControl',
  'targetArtifactOrEnchantment',
  'targetPermanent',
  'targetPermanentYouControl',
  'targetPermanentOpponentControls',
  'targetCardInAGraveyard',
] as const;

const NUMBER_WORDS: Readonly<Record<number, string>> = {
  1: 'one',
  2: 'two',
  3: 'three',
  4: 'four',
  5: 'five',
  6: 'six',
  7: 'seven',
  8: 'eight',
  9: 'nine',
  10: 'ten',
};

export const pareto44bVintageCubeFamily = [
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto44bVintageCubeAction'),
      mode: z.enum([
        'balanceLandsHandsCreatures',
        'windsOfAbandon',
        'bounceNonlandDrawIfControlled',
        'flashCreatureFromHand',
        'chainOfSmog',
        'destroyUpToTwoArtifactsOrEnchantments',
        'grantHexproofIndestructibleGainLife',
        'destroyAllArtifactsAndCreaturesMvXOrLess',
        'sunfallExileAllCreaturesIncubateX',
        'wrennRetraceEmblem',
        'garrukAttackBoostUntilNextTurn',
        'untapArtifactOrCreatureCounterIfBoth',
        'tezzeretCombatRobotEmblem',
        'oneRingBurdenDraw',
        'mayTapOrUntapTargetCreature',
        'putStunCounterOnTappedCreature',
        'currencyConverterProcessExiled',
        'memoryJarExileHandsDrawSeven',
        'eachOpponentSacrificesCreatures',
        'lookRandomHandCardDrawNextUpkeep',
        'blinkNonlandPermanentYouControl',
        'lookOpponentHandExileNonlandUntilLeaves',
        'lookOpponentHandExileNonlandAndDraw',
        'cloakAndDaggerExileUntilLeaves',
        'cecilLoseDamageLifeMaybeTransform',
        'otherAttackingCreaturesGainIndestructible',
        'damageDefendingPlayerPerArtifact',
        'screamingNemesisReflectDamage',
        'scythecatLandfallCounterOrDouble',
        'ursineMonstrosityBeginCombat',
        'copySelfSpellIfCastAnotherThisTurn',
        'tishanaCounterAbilityLoseAllAbilities',
        'millDamageMayPutCreatureToHand',
        'kinnanExtraNonlandMana',
        'kinnanLookTopFivePutNonHuman',
        'okoyeCounterAndMonarchAttackGrant',
      ]),
      target: TargetSpecSchema,
      scope: z.enum(['permanentsOpponentsControl']).optional(),
      scopeFilter: TargetFilterSchema.optional(),
      count: z.int().min(1).max(20).optional(),
      printedReminder: z.literal(true).optional(),
    }),
    render: (effect) => {
      switch (effect.mode) {
        case 'balanceLandsHandsCreatures':
          return 'Each player chooses a number of lands they control equal to the number of lands controlled by the player who controls the fewest, then sacrifices the rest. Players discard cards and sacrifice creatures the same way.';
        case 'windsOfAbandon':
          return effect.scope === 'permanentsOpponentsControl'
            ? "Exile each creature you don't control. For each creature exiled this way, its controller searches their library for a basic land card. Those players put those cards onto the battlefield tapped, then shuffle."
            : "Exile target creature you don't control. For each creature exiled this way, its controller searches their library for a basic land card. Those players put those cards onto the battlefield tapped, then shuffle.";
        case 'bounceNonlandDrawIfControlled':
          return "Return target nonland permanent to its owner's hand. If you controlled that permanent, draw a card.";
        case 'flashCreatureFromHand':
          return 'You may put a creature card from your hand onto the battlefield. If you do, sacrifice it unless you pay its mana cost reduced by {2}.';
        case 'chainOfSmog':
          return 'Target player discards two cards. That player may copy this spell and may choose a new target for that copy.';
        case 'destroyUpToTwoArtifactsOrEnchantments':
          return 'Destroy up to two target artifacts and/or enchantments.';
        case 'grantHexproofIndestructibleGainLife': {
          const life = effect.count ?? 2;
          const base = `Target permanent you control gains hexproof and indestructible until end of turn. You gain ${String(life)} life.`;
          return effect.printedReminder === true
            ? `${base} (A permanent with hexproof and indestructible can't be the target of spells or abilities your opponents control. Damage and effects that say "destroy" don't destroy it.)`
            : base;
        }
        case 'destroyAllArtifactsAndCreaturesMvXOrLess':
          return 'Destroy all artifacts and creatures with mana value X or less.';
        case 'sunfallExileAllCreaturesIncubateX': {
          const base = 'Exile all creatures. Incubate X, where X is the number of creatures exiled this way.';
          return effect.printedReminder === true
            ? `${base} (Create an Incubator token with X +1/+1 counters on it and "{2}: Transform this token." It transforms into a 0/0 Phyrexian artifact creature.)`
            : base;
        }
        case 'wrennRetraceEmblem': {
          const base = 'You get an emblem with "Instant and sorcery cards in your graveyard have retrace."';
          return effect.printedReminder === true
            ? `${base} (You may cast instant and sorcery cards from your graveyard by discarding a land card in addition to paying their other costs.)`
            : base;
        }
        case 'garrukAttackBoostUntilNextTurn':
          return 'Until your next turn, whenever one or more creatures attack one of your opponents, those creatures get +2/+2 and gain trample until end of turn.';
        case 'untapArtifactOrCreatureCounterIfBoth':
          return "Untap target artifact or creature. If it's an artifact creature, put a +1/+1 counter on it.";
        case 'tezzeretCombatRobotEmblem':
          return 'You get an emblem with "At the beginning of combat on your turn, put three +1/+1 counters on target artifact you control. If it\'s not a creature, it becomes a 0/0 Robot artifact creature."';
        case 'oneRingBurdenDraw':
          return 'Put a burden counter on The One Ring, then draw a card for each burden counter on The One Ring.';
        case 'mayTapOrUntapTargetCreature':
          return 'You may tap or untap target creature.';
        case 'putStunCounterOnTappedCreature': {
          const base = 'Put a stun counter on up to one target tapped creature.';
          return effect.printedReminder === true
            ? `${base} (If a permanent with a stun counter would become untapped, remove one from it instead.)`
            : base;
        }
        case 'currencyConverterProcessExiled':
          return "Put a card exiled with this artifact into its owner's graveyard. If it's a land card, create a Treasure token. If it's a nonland card, create a 2/2 black Rogue creature token.";
        case 'memoryJarExileHandsDrawSeven':
          return 'Each player exiles all cards from their hand face down and draws seven cards. At the beginning of the next end step, each player discards their hand and returns to their hand each card they exiled this way.';
        case 'eachOpponentSacrificesCreatures': {
          const n = effect.count ?? 3;
          const word = NUMBER_WORDS[n] ?? String(n);
          return `Each opponent sacrifices ${word} ${n === 1 ? 'creature' : 'creatures'} of their choice.`;
        }
        case 'lookRandomHandCardDrawNextUpkeep':
          return "Look at a card at random in target player's hand. You draw a card at the beginning of the next turn's upkeep.";
        case 'blinkNonlandPermanentYouControl':
          return "Exile up to one target nonland permanent you control, then return that card to the battlefield under its owner's control.";
        case 'lookOpponentHandExileNonlandUntilLeaves':
          return "Look at target opponent's hand. You may exile a nonland card from it until this creature leaves the battlefield.";
        case 'lookOpponentHandExileNonlandAndDraw':
          return "Look at target opponent's hand. You may choose a nonland card from it. If you do, that player exiles that card, then draws a card.";
        case 'cloakAndDaggerExileUntilLeaves':
          return 'Choose target opponent and up to one target creature they control. They reveal their hand. You may exile a nonland card from their hand or the chosen creature until Cloak and Dagger leave the battlefield.';
        case 'cecilLoseDamageLifeMaybeTransform':
          return 'You lose that much life. Then if your life total is less than or equal to half your starting life total, untap Cecil and transform it.';
        case 'otherAttackingCreaturesGainIndestructible':
          return 'Other attacking creatures gain indestructible until end of turn.';
        case 'damageDefendingPlayerPerArtifact':
          return 'It deals damage to defending player equal to the number of artifacts they control.';
        case 'screamingNemesisReflectDamage':
          return "It deals that much damage to any other target. If a player is dealt damage this way, they can't gain life for the rest of the game.";
        case 'scythecatLandfallCounterOrDouble':
          return 'Put a +1/+1 counter on target creature you control. If this is the second time this ability has resolved this turn, double the number of +1/+1 counters on that creature instead.';
        case 'ursineMonstrosityBeginCombat':
          return 'Mill a card and choose an opponent at random. This creature attacks that player this combat if able. Until end of turn, this creature gains indestructible and gets +1/+1 for each card type among cards in your graveyard.';
        case 'copySelfSpellIfCastAnotherThisTurn': {
          const base = "If you've cast another spell this turn, copy this spell.";
          return effect.printedReminder === true ? `${base} (The copy becomes a token.)` : base;
        }
        case 'tishanaCounterAbilityLoseAllAbilities': {
          const base =
            'Counter up to one target activated or triggered ability. If an ability of an artifact, creature, or planeswalker is countered this way, that permanent loses all abilities for as long as this creature remains on the battlefield.';
          return effect.printedReminder === true ? `${base} (Mana abilities can't be targeted.)` : base;
        }
        case 'millDamageMayPutCreatureToHand':
          return 'You may mill that many cards. If you do, you may put a creature card from among them into your hand.';
        case 'kinnanExtraNonlandMana':
          return 'Add one mana of any type that permanent produced.';
        case 'kinnanLookTopFivePutNonHuman':
          return 'Look at the top five cards of your library. You may put a non-Human creature card from among them onto the battlefield. Put the rest on the bottom of your library in a random order.';
        case 'okoyeCounterAndMonarchAttackGrant':
          return 'Put a +1/+1 counter on target creature. Whenever that creature attacks the monarch this turn, it gains double strike and trample until end of turn.';
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: PARETO44B_HAND_TARGETS,
      checkParams: noParams,
    },
    listings: { targetCount: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
