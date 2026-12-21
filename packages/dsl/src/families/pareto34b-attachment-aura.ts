/**
 * Pareto 34B general CR-faithful effect family for `attachment.aura` blockers:
 * - `auraTapHostAndSecondary`: ETB tap enchanted creature/permanent with optional
 *   pay-to-tap, color gate, remove-from-combat, remove-all-counters, unattach Equipment,
 *   investigate, scry, token creation, or draw-per-tapped-creature.
 * - `auraHostTriggerAction`: parameterized triggers on enchanted permanent (destroy/exile/
 *   shuffle host, sacrifice self, sacrifice host unless pay/discard/sacrifice-land/attacked,
 *   damage/life-loss to host controller, double +1/+1 counters with optional power-check draw,
 *   return host to battlefield tapped or hand, manifest top card, suspect host, untap if subtype,
 *   unblockable if power <= N, Aura counters, discover, bounce/destroy opponent permanent,
 *   search library for land/creature).
 * - `auraBreathOfFury`: CR 500.8 / 701.17 sacrifice host, reattach Aura to another controlled
 *   creature, untap all controlled creatures, add an extra combat phase.
 * - `auraShiftingShadow`: destroy enchanted creature, reveal until creature card, put onto
 *   battlefield attached to this Aura, rest on bottom in random order.
 * - `auraAddManaEqualToHostManaCost`: add mana matching enchanted permanent's mana cost.
 * - `auraReturnSelfAndPutCountersOnHost`: put N +1/+1 counters on enchanted creature (pairs with
 *   return-self-to-hand activation cost like Krasis Incubation).
 * - `auraEnchantedPlayerAction`: Enchant player / Enchant opponent triggers (half life loss,
 *   attacking enchanted opponent life/draw/reattach, both draw, extra upkeep/beginning phase,
 *   create Clue/Food/Junk tokens).
 * - `auraHostCombatOrUtilityAction`: attach-to-entering creature, temporary P/T/keyword pumps,
 *   all non-subtype -N/-N until EOT, Spirit token creation, temporary copy token exiled at EOC,
 *   host deals power damage to target/all creatures, additional land mana, regenerate host,
 *   temporary control of host, animate enchanted land until EOT, damage prevention/redirection.
 * - `auraModalHostAction`: two-mode Aura triggers (destroy enchanted permanent or gain life;
 *   deal 1 damage or gain 1 life).
 * - `auraGraveyardOrZoneReturnAction`: return Aura from graveyard to hand/battlefield, or
 *   return Aura to owner's hand and create a token.
 */
import { z } from 'zod';
import { ManaCostSchema } from '../mana';
import { TargetSpecSchema } from '../targets';
import {
  COLOR_WORDS,
  ColorSchema,
  GRANTABLE_KEYWORD_PRINT_NAMES,
  GrantableKeywordSchema,
  KEYWORD_PRINT_NAMES,
  KeywordSchema,
  SUBTYPE_PATTERN,
} from '../vocabulary';
import { defineEffectKind } from './family';

const noParams = () => [];

const AuraTokenSpec34bSchema = z.strictObject({
  power: z.int().min(0).max(20),
  toughness: z.int().min(0).max(20),
  colors: z.array(ColorSchema).max(5),
  subtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).min(1).max(3),
  keywords: z.array(KeywordSchema).max(3).default([]),
  cantBeBlocked: z.literal(true).optional(),
  name: z.string().min(1).max(40).optional(),
});

function renderToken34b(spec: z.infer<typeof AuraTokenSpec34bSchema>): string {
  const colorText =
    spec.colors.length === 0 ? 'colorless' : spec.colors.map((c) => COLOR_WORDS[c]).join(' and ');
  const kwText =
    spec.keywords.length === 0
      ? ''
      : ` with ${spec.keywords.map((k) => KEYWORD_PRINT_NAMES[k]).join(' and ')}`;
  const unblockText = spec.cantBeBlocked === true ? ' with "This token can\'t be blocked."' : '';
  const nameText = spec.name !== undefined ? ` named ${spec.name}` : '';
  return `a ${spec.power}/${spec.toughness} ${colorText} ${spec.subtypes.join(' ')} creature token${nameText}${kwText}${unblockText}`;
}

export const pareto34bAttachmentAuraFamily = [
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('auraTapHostAndSecondary'),
      hostWord: z.enum(['creature', 'permanent']).default('creature'),
      optionalPayMana: ManaCostSchema.optional(),
      onlyIfHostColor: ColorSchema.optional(),
      onlyIfControlToken: z.literal(true).optional(),
      removeFromCombat: z.literal(true).optional(),
      removeAllCounters: z.literal(true).optional(),
      unattachIfEquipment: z.literal(true).optional(),
      investigate: z.literal(true).optional(),
      scry: z.int().min(1).max(5).optional(),
      createToken: AuraTokenSpec34bSchema.optional(),
      drawPerTappedHostControllerCreature: z.literal(true).optional(),
    }),
    render: (effect) => {
      const host = `enchanted ${effect.hostWord}`;
      if (effect.drawPerTappedHostControllerCreature === true) {
        return `Remove ${host} from combat. Then draw a card for each tapped creature its controller controls.`;
      }
      const parts: string[] = [`Tap ${host}`];
      if (effect.removeFromCombat === true) parts.push('remove it from combat');
      if (effect.removeAllCounters === true) parts.push('remove all counters from it');
      if (effect.investigate === true) parts.push('investigate');
      if (effect.createToken !== undefined) parts.push(`create ${renderToken34b(effect.createToken)}`);
      let out = `${parts.join(' and ')}.`;
      if (effect.scry !== undefined) out = `${out.slice(0, -1)}, then scry ${effect.scry}.`;
      if (effect.unattachIfEquipment === true) out += " If it's an Equipment, unattach it.";
      if (effect.optionalPayMana !== undefined) out = `You may pay mana. If you do, ${out.toLowerCase()}`;
      if (effect.onlyIfHostColor !== undefined) {
        out = `If ${host} is ${COLOR_WORDS[effect.onlyIfHostColor]}, ${out.toLowerCase()}`;
      }
      if (effect.onlyIfControlToken === true) out = `If you control a token, ${out.toLowerCase()}`;
      return out;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('auraHostTriggerAction'),
      action: z.enum([
        'destroyHost',
        'exileHost',
        'shuffleHostIntoLibrary',
        'sacrificeSelf',
        'sacrificeSelfIfNoSubtype',
        'sacrificeHostUnlessPay',
        'damageHostController',
        'hostControllerLosesLife',
        'doubleHostPlusCounters',
        'returnHostToBattlefieldTapped',
        'returnHostToOwnerHand',
        'manifestTopCard',
        'suspectHost',
        'untapHostIfSubtype',
        'hostCantBeBlockedThisTurn',
        'putAuraCounter',
        'removeAuraCounterGainLife',
        'discover',
        'bounceTargetOpponentCreature',
        'destroyTargetOpponentArtifact',
        'searchBasicLandToBattlefieldTapped',
        'searchCreatureToBattlefield',
        'gainLifeEqualToTriggeringDamage',
        'putMinusCounterOnHost',
      ]),
      amount: z.int().min(0).max(20).optional(),
      amountSource: z
        .enum(['fixed', 'hostPower', 'hostToughness', 'triggeringDamage', 'auraCounters'])
        .optional(),
      unlessKind: z
        .enum([
          'payGeneric',
          'payHostManaCost',
          'discardCard',
          'sacrificeLand',
          'sacrificeHost',
          'attackedThisTurn',
          'payGenericOrLife',
        ])
        .optional(),
      unlessAmount: z.int().min(1).max(10).optional(),
      cantRegenerate: z.literal(true).optional(),
      gainHostToughnessLife: z.literal(true).optional(),
      drawIfPowerAtLeast: z.int().min(1).max(20).optional(),
      subtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).min(1).max(3).optional(),
      maxPower: z.int().min(0).max(10).optional(),
      counterName: z.string().min(1).max(24).optional(),
      optional: z.literal(true).optional(),
      target: TargetSpecSchema.optional(),
    }),
    render: (effect) => {
      switch (effect.action) {
        case 'destroyHost':
          return effect.cantRegenerate === true
            ? "Destroy enchanted creature. It can't be regenerated."
            : 'Destroy enchanted creature.';
        case 'exileHost':
          return 'Exile enchanted creature.';
        case 'shuffleHostIntoLibrary':
          return "Shuffle enchanted creature into its owner's library.";
        case 'sacrificeSelf':
          return 'Sacrifice this Aura.';
        case 'sacrificeSelfIfNoSubtype':
          return `If you control no ${(effect.subtypes ?? ['Demon']).join(' or ')}s, sacrifice this Aura.`;
        case 'sacrificeHostUnlessPay':
          return effect.unlessKind === 'attackedThisTurn'
            ? 'Sacrifice this creature unless it attacked this turn.'
            : 'Enchanted permanent is sacrificed unless its controller pays the required cost.';
        case 'damageHostController':
          return "This Aura deals damage to enchanted permanent's controller.";
        case 'hostControllerLosesLife':
          return "Enchanted permanent's controller loses life.";
        case 'doubleHostPlusCounters':
          return effect.drawIfPowerAtLeast !== undefined
            ? `Double the number of +1/+1 counters on enchanted creature. Then if it has power ${effect.drawIfPowerAtLeast} or greater, draw a card.`
            : 'Double the number of +1/+1 counters on enchanted creature.';
        case 'returnHostToBattlefieldTapped':
          return "Return that card to the battlefield tapped under its owner's control.";
        case 'returnHostToOwnerHand':
          return "Return that card to its owner's hand.";
        case 'manifestTopCard':
          return 'Manifest the top card of your library.';
        case 'suspectHost':
          return 'Suspect enchanted creature.';
        case 'untapHostIfSubtype':
          return `If enchanted creature is a ${(effect.subtypes ?? []).join(' or ')}, untap it.`;
        case 'hostCantBeBlockedThisTurn':
          return "Enchanted creature can't be blocked this turn.";
        case 'putAuraCounter':
          return `Put a ${effect.counterName ?? 'charge'} counter on this Aura.`;
        case 'removeAuraCounterGainLife':
          return `Remove a ${effect.counterName ?? 'vitality'} counter from this Aura. If you do, you gain 1 life.`;
        case 'discover':
          return `Discover ${effect.amount ?? 3}.`;
        case 'bounceTargetOpponentCreature':
          return "Return target creature that player controls to its owner's hand.";
        case 'destroyTargetOpponentArtifact':
          return 'Destroy target artifact that player controls.';
        case 'searchBasicLandToBattlefieldTapped':
          return 'Search your library for a basic land card, put that card onto the battlefield tapped, then shuffle.';
        case 'searchCreatureToBattlefield':
          return 'Search your library for a creature card, put that card onto the battlefield, then shuffle.';
        case 'gainLifeEqualToTriggeringDamage':
          return 'You gain that much life.';
        case 'putMinusCounterOnHost':
          return 'Put a -1/-1 counter on enchanted creature.';
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [
        'targetCreature',
        'targetArtifactOrEnchantment',
        'targetCreatureOpponentControls',
      ],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('auraBreathOfFury'),
    }),
    render: () =>
      'Sacrifice enchanted creature and attach this Aura to a creature you control. If you do, untap all creatures you control and after this phase, there is an additional combat phase.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('auraShiftingShadow'),
    }),
    render: () =>
      'Destroy enchanted creature. Reveal cards from the top of your library until you reveal a creature card. Put that card onto the battlefield and attach this Aura to it, then put all other cards revealed this way on the bottom of your library in a random order.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('auraAddManaEqualToHostManaCost'),
    }),
    render: () => "Add mana equal to enchanted permanent's mana cost.",
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('auraReturnSelfAndPutCountersOnHost'),
      count: z.int().min(1).max(10),
      target: TargetSpecSchema.optional(),
    }),
    render: (effect) => `Put ${effect.count} +1/+1 counters on enchanted creature.`,
    rules: { generatableTargets: [], handAuthoredTargets: ['enchantedCreature'], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('auraEnchantedPlayerAction'),
      action: z.enum([
        'loseHalfLifeRoundedUp',
        'opponentLosesLifeDrawAndGain',
        'bothDrawCard',
        'attachSelfToAttackingPlayer',
        'additionalUpkeep',
        'additionalBeginningPhase',
        'createClueFoodJunk',
      ]),
      amount: z.int().min(1).max(10).optional(),
    }),
    render: (effect) => {
      switch (effect.action) {
        case 'loseHalfLifeRoundedUp':
          return 'Enchanted player loses half their life, rounded up.';
        case 'opponentLosesLifeDrawAndGain':
          return `Enchanted player loses ${effect.amount ?? 2} life. You draw a card and gain ${effect.amount ?? 2} life.`;
        case 'bothDrawCard':
          return 'You and enchanted player each draw a card.';
        case 'attachSelfToAttackingPlayer':
          return 'You may attach this Aura to that player.';
        case 'additionalUpkeep':
          return 'Enchanted player gets an additional upkeep step after this step.';
        case 'additionalBeginningPhase':
          return 'There is an additional beginning phase after this phase.';
        case 'createClueFoodJunk':
          return 'Enchanted opponent creates a Clue token, a Food token, and a Junk token.';
      }
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('auraHostCombatOrUtilityAction'),
      action: z.enum([
        'attachToEnteringCreature',
        'pumpHostUntilEot',
        'allNonSubtypeGetStatsUntilEot',
        'createToken',
        'createCopyTokenExileAtEoc',
        'hostDealsPowerDamageToTargetNoCombat',
        'hostDealsPowerDamageToEachCreature',
        'addAdditionalLandMana',
        'grantProtectionFromChosenColorUntilEot',
        'preventNextDamageRedirectToTarget',
        'preventNextDamageFromSource',
        'regenerateHost',
        'gainControlOfHostUntilEot',
        'animateHostLandUntilEot',
      ]),
      optional: z.literal(true).optional(),
      opponentsOnly: z.literal(true).optional(),
      power: z.int().min(-10).max(10).optional(),
      toughness: z.int().min(-10).max(10).optional(),
      keyword: GrantableKeywordSchema.optional(),
      perCountKind: z.enum(['attackingCreatures', 'controlledCreatures', 'blockers']).optional(),
      subtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      color: ColorSchema.optional(),
      token: AuraTokenSpec34bSchema.optional(),
      untap: z.literal(true).optional(),
      target: TargetSpecSchema.optional(),
    }),
    render: (effect) => {
      switch (effect.action) {
        case 'attachToEnteringCreature':
          return effect.optional === true
            ? 'You may attach this Aura to that creature.'
            : 'Attach this Aura to that creature.';
        case 'pumpHostUntilEot': {
          const kw =
            effect.keyword !== undefined ? ` and gains ${GRANTABLE_KEYWORD_PRINT_NAMES[effect.keyword]}` : '';
          return `Enchanted creature gets ${effect.power ?? 0}/${effect.toughness ?? 0}${kw} until end of turn.`;
        }
        case 'allNonSubtypeGetStatsUntilEot':
          return `All non-${effect.subtype ?? 'Demon'} creatures get ${effect.power ?? -2}/${effect.toughness ?? -2} until end of turn.`;
        case 'createToken':
          return effect.token !== undefined
            ? `Create ${renderToken34b(effect.token)}.`
            : 'Create a 1/1 white Spirit creature token with flying.';
        case 'createCopyTokenExileAtEoc':
          return "Create a token that's a copy of enchanted creature. Exile that token at end of combat.";
        case 'hostDealsPowerDamageToTargetNoCombat':
          return 'Enchanted creature deals damage equal to its power to target creature and assigns no combat damage this turn.';
        case 'hostDealsPowerDamageToEachCreature':
          return "This Aura deals damage equal to the sacrificed creature's power to each creature.";
        case 'addAdditionalLandMana':
          return `Enchanted land's controller adds an additional {${effect.color ?? 'G'}}.`;
        case 'grantProtectionFromChosenColorUntilEot':
          return 'Target creature gains protection from the chosen color until end of turn.';
        case 'preventNextDamageRedirectToTarget':
          return 'The next 1 damage that would be dealt to enchanted creature this turn is dealt to any target instead.';
        case 'preventNextDamageFromSource':
          return 'Prevent the next damage that would be dealt to enchanted creature this turn.';
        case 'regenerateHost':
          return 'Regenerate enchanted creature.';
        case 'gainControlOfHostUntilEot':
          return effect.untap === true
            ? 'Untap enchanted land. You gain control of that land until end of turn.'
            : 'Gain control of enchanted land until end of turn.';
        case 'animateHostLandUntilEot':
          return `Until end of turn, enchanted land becomes a ${effect.power ?? 2}/${effect.toughness ?? 5} creature. It's still a land.`;
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature', 'anyTarget', 'targetPlayerOrPlaneswalker'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('auraModalHostAction'),
      variant: z.enum(['destroyHostOrGainLife', 'damagePlayerOrGainLife']),
      amount: z.int().min(1).max(10),
      target: TargetSpecSchema.optional(),
    }),
    render: (effect) =>
      effect.variant === 'destroyHostOrGainLife'
        ? `Choose one — Destroy enchanted permanent; or you gain ${effect.amount} life.`
        : `Choose one — This Aura deals ${effect.amount} damage to target player; or target player gains ${effect.amount} life.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPlayer', 'targetPlayerOrPlaneswalker'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('auraGraveyardOrZoneReturnAction'),
      destination: z.enum(['hand', 'battlefield']),
      createToken: AuraTokenSpec34bSchema.optional(),
    }),
    render: (effect) => {
      const base =
        effect.destination === 'hand'
          ? "Return this card to its owner's hand."
          : 'Return this card from your graveyard to the battlefield.';
      return effect.createToken !== undefined
        ? `${base} Create ${renderToken34b(effect.createToken)}.`
        : base;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
