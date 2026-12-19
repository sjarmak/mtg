/**
 * Pareto 29B general CR-faithful effect family for remaining Auras & Equipment:
 * - One with the Kami (`createSpiritTokensForDyingCreaturePower`)
 * - Dragon Fangs / Scales / Breath / Wings / Shadow & Smoke Shroud
 *   (`returnSelfFromGraveyardAttachedToTriggeringCreature`)
 * - Gryff's Boon / Eagle's Rescue / Reins of the Vinesteed
 *   (`returnSelfFromGraveyardAttachedToTarget`)
 * - Junk Jet (`doubleEquippedCreaturePowerUntilEndOfTurn`)
 * - Atomic Microsizer (`microsizerUnblockableAndBasePtUntilEndOfTurn`)
 * - Attach-on-ETB Equipment (`attachEquipmentAndBonus`, `manifestDreadAndAttachSelf`,
 *   `createArtifactAndCreatureTokenAndAttachSelf`)
 * - Umbra armor Auras (`attachAuraToTargetCreature`, `createModifiedTokenCopyOfEnchantedCreature`)
 * - Reconfigure Equipment (`addManaEqualToTriggeringCreaturePower`,
 *   `goadAllCreaturesDefendingPlayerControls`, `sacrificeAttachmentOrHostForCardDraw`,
 *   `exileGraveyardCardAndGrowSelf`, `reconfigureOrEquipmentPump`)
 * - For Mirrodin! / Job select / Scryfall Aura & Equipment patterns
 *   (`becomeCopyOfTargetWhileAttached`, `attachmentHostDealsPowerDamageOrFights`,
 *   `gainLifeEqualToTriggeringDamage`, `putCountersEqualToTriggeringDamageOnHost`,
 *   `hostControllerLosesTriggeringDamageLife`, `drawCardsEqualToTriggeringDamage`,
 *   `gainLifeAndDrawEqualToHostToughness`, `drawForEachModifiedOrEquipmentYouControl`,
 *   `enchantedCreatureAndSharedTypeBonusUntilEndOfTurn`, `destroyAttachmentRelatedCreatures`,
 *   `unattachAttachmentAndEffect`, `tapAndModifyEnchantedHost`, `enchantedHostAction`,
 *   `attachmentHostDoesNotUntapNextTurn`, `delayedNextUpkeepDraw`,
 *   `optionalReturnLandToPumpEquipped`, `tapDefendingCreatureWithEquipmentBonus`,
 *   `drawDiscardAndOpponentLosesDiscardedMvLife`, `putSoulCounterPerLifeLossPlayer`,
 *   `createAttackingTokenOnEquippedAttack`, `triggeringPlayerSacrificesLand`,
 *   `sacrificeAttachmentOrHostUnlessCondition`, `sacrificeSelfEquipmentToDealDamage`,
 *   `drawIfThreeOrMoreAttackers`)
 */
import { z } from 'zod';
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

const SimpleTokenSpec29bSchema = z.strictObject({
  power: z.int().min(0).max(20),
  toughness: z.int().min(0).max(20),
  colors: z.array(ColorSchema).max(5),
  subtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).min(1).max(3),
  keywords: z.array(KeywordSchema).max(3).default([]),
  artifact: z.literal(true).optional(),
});

function renderToken29b(spec: z.infer<typeof SimpleTokenSpec29bSchema>): string {
  const colorText =
    spec.colors.length === 0 ? 'colorless' : spec.colors.map((c) => COLOR_WORDS[c]).join(' and ');
  const artText = spec.artifact === true ? ' artifact' : '';
  const kwText =
    spec.keywords.length === 0
      ? ''
      : ` with ${spec.keywords.map((k) => KEYWORD_PRINT_NAMES[k]).join(' and ')}`;
  return `a ${spec.power}/${spec.toughness} ${colorText} ${spec.subtypes.join(' ')}${artText} creature token${kwText}`;
}

export const pareto29bAurasEquipmentFamily = [
  defineEffectKind({
    /** One with the Kami: create X 1/1 colorless Spirit creature tokens, where X is dying creature's power. */
    schema: z.strictObject({
      kind: z.literal('createSpiritTokensForDyingCreaturePower'),
    }),
    render: () => "Create X 1/1 colorless Spirit creature tokens, where X is that creature's power.",
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Dragon Fangs / Scales / Breath / Wings / Shadow & Smoke Shroud: return Aura from graveyard attached to triggering creature. */
    schema: z.strictObject({
      kind: z.literal('returnSelfFromGraveyardAttachedToTriggeringCreature'),
    }),
    render: () => 'Return this card from your graveyard to the battlefield attached to that creature.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Gryff's Boon / Eagle's Rescue / Reins of the Vinesteed: return Aura from graveyard attached to target creature (or matching subtype creature). */
    schema: z.strictObject({
      kind: z.literal('returnSelfFromGraveyardAttachedToTarget'),
      target: TargetSpecSchema.optional(),
      shareSubtypeWithTriggering: z.literal(true).optional(),
    }),
    render: (effect) =>
      effect.shareSubtypeWithTriggering === true
        ? 'Return this card from your graveyard to the battlefield attached to a creature that shares a creature type with that creature.'
        : 'Return this card from your graveyard to the battlefield attached to target creature.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature', 'targetCreatureYouControl'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Junk Jet: double equipped creature's power until end of turn. */
    schema: z.strictObject({
      kind: z.literal('doubleEquippedCreaturePowerUntilEndOfTurn'),
    }),
    render: () => "Double equipped creature's power until end of turn.",
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'pump' },
  }),

  defineEffectKind({
    /** Atomic Microsizer: up to one target creature can't be blocked this turn and has base P/T 1/1 until end of turn. */
    schema: z.strictObject({
      kind: z.literal('microsizerUnblockableAndBasePtUntilEndOfTurn'),
      target: TargetSpecSchema,
      power: z.int().min(0).max(20).default(1),
      toughness: z.int().min(0).max(20).default(1),
    }),
    render: (effect) =>
      `Choose up to one target creature. That creature can't be blocked this turn and has base power and toughness ${String(effect.power)}/${String(effect.toughness)} until end of turn.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'pump' },
  }),

  defineEffectKind({
    /**
     * Attach-on-ETB Equipment with optional immediate bonus (Barbed Bloodletter, Hidden Blade,
     * Celestial Armor, Magitek Scythe, Hunter's Bow, Novel Nunchaku, Phantom Blade,
     * Assassin Gauntlet, Pre-War Formalwear, Rosethorn Halberd, etc.).
     */
    schema: z.strictObject({
      kind: z.literal('attachEquipmentAndBonus'),
      target: TargetSpecSchema,
      optionalAttach: z.literal(true).optional(),
      reanimateFromGraveyard: z.literal(true).optional(),
      grantKeywordsUntilEot: z.array(GrantableKeywordSchema).max(3).optional(),
      grantWitherUntilEot: z.literal(true).optional(),
      ifSubtypeGrantDeathtouch: z.string().regex(SUBTYPE_PATTERN).optional(),
      mustBeBlockedUntilEot: z.literal(true).optional(),
      secondaryAction: z
        .enum([
          'fightOpponentCreature',
          'dealPowerDamageToOpponentCreature',
          'destroyOtherCreature',
          'tapAllOpponentCreatures',
        ])
        .optional(),
    }),
    render: (effect) => {
      if (effect.reanimateFromGraveyard === true) {
        return 'Return target creature card from your graveyard to the battlefield and attach this Equipment to it.';
      }
      const parts = ['Attach this Equipment to target creature you control.'];
      if (effect.grantWitherUntilEot === true) parts.push('That creature gains wither until end of turn.');
      if (effect.grantKeywordsUntilEot !== undefined && effect.grantKeywordsUntilEot.length > 0) {
        parts.push(
          `That creature gains ${effect.grantKeywordsUntilEot.map((k) => GRANTABLE_KEYWORD_PRINT_NAMES[k]).join(' and ')} until end of turn.`,
        );
      }
      if (effect.ifSubtypeGrantDeathtouch !== undefined) {
        parts.push(
          `If that creature is a ${effect.ifSubtypeGrantDeathtouch}, it gains deathtouch until end of turn.`,
        );
      }
      if (effect.mustBeBlockedUntilEot === true) parts.push('It must be blocked this turn if able.');
      if (effect.secondaryAction === 'fightOpponentCreature') {
        parts.push('Equipped creature fights up to one target creature an opponent controls.');
      } else if (effect.secondaryAction === 'dealPowerDamageToOpponentCreature') {
        parts.push(
          "That creature deals damage equal to its power to up to one target creature you don't control.",
        );
      } else if (effect.secondaryAction === 'destroyOtherCreature') {
        parts.push('Destroy up to one other target creature.');
      } else if (effect.secondaryAction === 'tapAllOpponentCreatures') {
        parts.push('Tap all creatures target opponent controls.');
      }
      return parts.join(' ');
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreatureYouControl', 'targetCardInYourGraveyard'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Dissection Tools / Conductive Machete / Cursed Windbreaker / Killer's Mask: manifest dread, then attach this Equipment to it. */
    schema: z.strictObject({
      kind: z.literal('manifestDreadAndAttachSelf'),
    }),
    render: () => 'Manifest dread, then attach this Equipment to that creature.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Field-Tested Frying Pan & Barbed Spike: optional artifact token + creature token (possibly artifact) + attach self. */
    schema: z.strictObject({
      kind: z.literal('createArtifactAndCreatureTokenAndAttachSelf'),
      predefinedArtifactToken: z.enum(['food', 'treasure', 'clue']).optional(),
      token: SimpleTokenSpec29bSchema,
    }),
    render: (effect) => {
      const pre =
        effect.predefinedArtifactToken === undefined
          ? ''
          : `Create a ${effect.predefinedArtifactToken[0]!.toUpperCase()}${effect.predefinedArtifactToken.slice(1)} token, then `;
      const body = `create ${renderToken29b(effect.token)}, then attach this Equipment to it.`;
      return pre === '' ? `${body[0]!.toUpperCase()}${body.slice(1)}` : `${pre}${body}`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Felidar Umbra / Detainment Spell / Kjeldoran Pride: attach this Aura to target creature. */
    schema: z.strictObject({
      kind: z.literal('attachAuraToTargetCreature'),
      target: TargetSpecSchema,
      excludeCurrentHost: z.literal(true).optional(),
    }),
    render: (effect) =>
      effect.excludeCurrentHost === true
        ? 'Attach this Aura to target creature other than enchanted creature.'
        : 'Attach this Aura to target creature.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature', 'targetCreatureYouControl'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Penumbra Umbra / Endless Evil: create token copy of enchanted creature with optional color or base P/T override. */
    schema: z.strictObject({
      kind: z.literal('createModifiedTokenCopyOfEnchantedCreature'),
      overrideColor: ColorSchema.optional(),
      overrideBasePt: z
        .strictObject({
          power: z.int().min(0).max(20),
          toughness: z.int().min(0).max(20),
        })
        .optional(),
    }),
    render: (effect) => {
      if (effect.overrideColor !== undefined) {
        return `Create a token that's a copy of enchanted creature, except the token is ${COLOR_WORDS[effect.overrideColor]}.`;
      }
      if (effect.overrideBasePt !== undefined) {
        return `Create a token that's a copy of enchanted creature, except the token is ${String(effect.overrideBasePt.power)}/${String(effect.overrideBasePt.toughness)}.`;
      }
      return "Create a token that's a copy of enchanted creature.";
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /**
     * Lothlórien Blade / Mage Slayer / Pitiless Fists / Meltstrider's Resolve /
     * Warbriar Blessing / Iroas's Blessing / Guilty Conscience / Blazing Sunsteel /
     * Trailblazer's Torch / Tormentor's Helm / Simian Sling:
     * host deals power/fixed/triggering damage or fights.
     */
    schema: z.strictObject({
      kind: z.literal('attachmentHostDealsPowerDamageOrFights'),
      hostKind: z.enum(['enchantedCreature', 'equippedCreature', 'selfOrEquippedCreature']),
      recipient: z.enum([
        'target',
        'defendingPlayer',
        'enchantedCreatureSelf',
        'eachOpponent',
        'eachBlockingCreature',
      ]),
      target: TargetSpecSchema.optional(),
      amountKind: z.enum(['hostPower', 'triggeringDamage', 'fixed']),
      fixedAmount: z.int().min(1).max(20).optional(),
      fight: z.literal(true).optional(),
    }),
    render: (effect) => {
      if (effect.fight === true) return 'Enchanted creature fights target creature an opponent controls.';
      if (effect.recipient === 'enchantedCreatureSelf') {
        return 'This Aura deals that much damage to enchanted creature.';
      }
      if (effect.recipient === 'defendingPlayer') {
        return effect.amountKind === 'hostPower'
          ? 'It deals damage equal to its power to defending player.'
          : `It deals ${String(effect.fixedAmount ?? 1)} damage to defending player.`;
      }
      if (effect.recipient === 'eachOpponent') {
        return `It deals ${String(effect.fixedAmount ?? 1)} damage to each opponent.`;
      }
      if (effect.recipient === 'eachBlockingCreature') {
        return `It deals ${String(effect.fixedAmount ?? 1)} damage to each creature blocking it.`;
      }
      if (effect.amountKind === 'triggeringDamage') {
        return 'It deals that much damage to any target.';
      }
      return effect.amountKind === 'hostPower'
        ? 'It deals damage equal to its power to target.'
        : `It deals ${String(effect.fixedAmount ?? 1)} damage to target.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [
        'anyTarget',
        'targetCreature',
        'targetCreatureOpponentControls',
        'targetPlayerOrPlaneswalker',
      ],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'damage' },
  }),

  defineEffectKind({
    /** Armadillo Cloak / Vampiric Kaelen / Spirit Loop / Soul Kaelen: you gain life equal to triggering damage. */
    schema: z.strictObject({
      kind: z.literal('gainLifeEqualToTriggeringDamage'),
    }),
    render: () => 'You gain that much life.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Power Fist / Panther Habit: put +1/+1 counters equal to triggering damage on host/self. */
    schema: z.strictObject({
      kind: z.literal('putCountersEqualToTriggeringDamageOnHost'),
      onSelf: z.literal(true).optional(),
    }),
    render: () => 'Put that many +1/+1 counters on it.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'counters' },
  }),

  defineEffectKind({
    /** Ragged Veins: enchanted creature's controller loses life equal to triggering damage. */
    schema: z.strictObject({
      kind: z.literal('hostControllerLosesTriggeringDamageLife'),
    }),
    render: () => 'Its controller loses that much life.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'damage' },
  }),

  defineEffectKind({
    /** Robe of the Archmagi: draw cards equal to triggering combat damage. */
    schema: z.strictObject({
      kind: z.literal('drawCardsEqualToTriggeringDamage'),
    }),
    render: () => 'You draw that many cards.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Fruit of the First Tree: you gain X life and draw X cards, where X is enchanted creature's toughness. */
    schema: z.strictObject({
      kind: z.literal('gainLifeAndDrawEqualToHostToughness'),
    }),
    render: () => 'You gain X life and draw X cards, where X is its toughness.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Biorganic Carapace / Swordsman's Steel: draw a card for each modified creature or Equipment you control. */
    schema: z.strictObject({
      kind: z.literal('drawForEachModifiedOrEquipmentYouControl'),
      countKind: z.enum(['modifiedCreature', 'equipment']),
    }),
    render: (effect) =>
      effect.countKind === 'modifiedCreature'
        ? 'Draw a card for each modified creature you control.'
        : 'Draw a card for each Equipment you control.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Crown of Vigor / Suspicion / Ascension / Fury / Awe: enchanted creature and creatures sharing a type get bonus until EOT. */
    schema: z.strictObject({
      kind: z.literal('enchantedCreatureAndSharedTypeBonusUntilEndOfTurn'),
      power: z.int().min(-10).max(10).optional(),
      toughness: z.int().min(-10).max(10).optional(),
      keyword: GrantableKeywordSchema.optional(),
      protectionColors: z.array(ColorSchema).min(1).max(2).optional(),
    }),
    render: (effect) => {
      const parts: string[] = [];
      if (effect.power !== undefined && effect.toughness !== undefined) {
        const p = effect.power >= 0 ? `+${String(effect.power)}` : String(effect.power);
        const t = effect.toughness >= 0 ? `+${String(effect.toughness)}` : String(effect.toughness);
        parts.push(`get ${p}/${t}`);
      }
      if (effect.keyword !== undefined) {
        parts.push(`gain ${GRANTABLE_KEYWORD_PRINT_NAMES[effect.keyword]}`);
      }
      if (effect.protectionColors !== undefined) {
        parts.push(
          `gain protection from ${effect.protectionColors.map((c) => COLOR_WORDS[c]).join(' and from ')}`,
        );
      }
      return `Enchanted creature and other creatures that share a creature type with it ${parts.join(' and ')} until end of turn.`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'pump' },
  }),

  defineEffectKind({
    /**
     * Dead-Iron Sledge / Coils of the Medusa / Cryoshatter / Uncontrolled Infestation /
     * Spreading Algae / Venomous Fangs / Yoke of the Damned / Pooling Venom / Captain's Hook.
     */
    schema: z.strictObject({
      kind: z.literal('destroyAttachmentRelatedCreatures'),
      mode: z.enum([
        'enchantedHost',
        'triggeringCreature',
        'bothEquippedAndTriggering',
        'nonWallBlockingEnchanted',
        'unattachedHost',
      ]),
    }),
    render: (effect) => {
      switch (effect.mode) {
        case 'enchantedHost':
          return 'Destroy enchanted permanent.';
        case 'triggeringCreature':
          return 'Destroy that creature.';
        case 'bothEquippedAndTriggering':
          return 'Destroy both creatures.';
        case 'nonWallBlockingEnchanted':
          return 'Destroy all non-Wall creatures blocking enchanted creature.';
        case 'unattachedHost':
          return 'Destroy that permanent.';
      }
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'destroy' },
  }),

  defineEffectKind({
    /**
     * Carry Away / Leonin Bola / Heartseeker / Razor Boomerang / Blinding Powder / Trusty Boomerang:
     * unattach source/host Equipment and perform its effect.
     */
    schema: z.strictObject({
      kind: z.literal('unattachAttachmentAndEffect'),
      action: z.enum([
        'unattachEnchantedEquipment',
        'tapTargetCreature',
        'destroyTargetCreature',
        'dealOneAndReturnToHand',
        'preventCombatDamageToSelf',
        'tapTargetAndReturnSelfEquipmentToHand',
      ]),
      target: TargetSpecSchema.optional(),
    }),
    render: (effect) => {
      switch (effect.action) {
        case 'unattachEnchantedEquipment':
          return 'Unattach enchanted Equipment.';
        case 'tapTargetCreature':
          return 'Tap target creature.';
        case 'destroyTargetCreature':
          return 'Destroy target creature.';
        case 'dealOneAndReturnToHand':
          return "It deals 1 damage to any target. Return this Equipment to its owner's hand.";
        case 'preventCombatDamageToSelf':
          return 'Prevent all combat damage that would be dealt to this creature this turn.';
        case 'tapTargetAndReturnSelfEquipmentToHand':
          return "Tap target creature. Return this Equipment to its owner's hand.";
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature', 'anyTarget'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'destroy' },
  }),

  defineEffectKind({
    /**
     * Aura ETB tap-host family (Tangle Kelp, Mesmerizing Dose, Bind the Monster, Honest Work,
     * Stop Cold, Flood the Engine, Tractor Beam, Psychic Overload, Weakstone's Subjugation,
     * Blossombind, Stay Hidden Stay Silent, Sleep Magic).
     */
    schema: z.strictObject({
      kind: z.literal('tapAndModifyEnchantedHost'),
      stunCounters: z.int().min(1).max(6).optional(),
      removeAllCounters: z.literal(true).optional(),
      proliferate: z.literal(true).optional(),
      loseLifeEqualToHostPower: z.literal(true).optional(),
    }),
    render: (effect) => {
      const parts = ['Tap enchanted permanent.'];
      if (effect.stunCounters !== undefined) {
        parts.push(`Put ${String(effect.stunCounters)} stun counters on it.`);
      }
      if (effect.removeAllCounters === true) parts.push('Remove all counters from it.');
      if (effect.proliferate === true) parts.push('Proliferate.');
      if (effect.loseLifeEqualToHostPower === true) parts.push('You lose life equal to its power.');
      return parts.join(' ');
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Tanuki Transplanter: add an amount of {G} equal to triggering creature's power. */
    schema: z.strictObject({
      kind: z.literal('addManaEqualToTriggeringCreaturePower'),
      color: ColorSchema.default('G'),
    }),
    render: (effect) =>
      `Add an amount of {${effect.color}} equal to its power. Until end of turn, you don't lose this mana as steps and phases end.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Komainu Battle Armor: goad each creature triggering/defending player controls. */
    schema: z.strictObject({
      kind: z.literal('goadAllCreaturesDefendingPlayerControls'),
    }),
    render: () => 'Goad each creature that player controls.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Ogre-Head Helm / Foot Chopper / Mystery Key: sacrifice host or self Equipment for card draw. */
    schema: z.strictObject({
      kind: z.literal('sacrificeAttachmentOrHostForCardDraw'),
      mode: z.enum(['discardHandDrawThree', 'drawEqualToHostPower', 'sacrificeSelfEquipmentDrawThree']),
    }),
    render: (effect) => {
      switch (effect.mode) {
        case 'discardHandDrawThree':
          return 'Sacrifice it. If you do, discard your hand, then draw three cards.';
        case 'drawEqualToHostPower':
          return 'Sacrifice it. If you do, draw cards equal to its power.';
        case 'sacrificeSelfEquipmentDrawThree':
          return 'Sacrifice this Equipment. If you do, draw three cards.';
      }
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Blade of Shared Souls: for as long as this Equipment remains attached, equipped creature becomes a copy of another target creature you control. */
    schema: z.strictObject({
      kind: z.literal('becomeCopyOfTargetWhileAttached'),
      target: TargetSpecSchema,
    }),
    render: () =>
      'For as long as this Equipment remains attached to it, have that creature become a copy of another target creature you control.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreatureYouControl'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /**
     * Direct enchanted-host actions (Second Wind, Sun Clasp, Phantom Wings, Briar Shield,
     * Soul Channeling, Dark Privilege, Stamina, Blessing of Leeches, Choking Restraints,
     * Lingering Death, Contempt, Biting Tether, Pretender's Claim).
     */
    schema: z.strictObject({
      kind: z.literal('enchantedHostAction'),
      action: z.enum([
        'tapHost',
        'untapHost',
        'returnHostToHand',
        'regenerateHost',
        'exileHost',
        'hostControllerSacrificesHost',
        'returnHostAndAuraToHand',
        'tapAllDefendingLands',
        'pumpHostUntilEot',
      ]),
      power: z.int().min(-10).max(10).optional(),
      toughness: z.int().min(-10).max(10).optional(),
    }),
    render: (effect) => {
      switch (effect.action) {
        case 'tapHost':
          return 'Tap enchanted creature.';
        case 'untapHost':
          return 'Untap enchanted creature.';
        case 'returnHostToHand':
          return "Return enchanted creature to its owner's hand.";
        case 'regenerateHost':
          return 'Regenerate enchanted creature.';
        case 'exileHost':
          return 'Exile enchanted creature.';
        case 'hostControllerSacrificesHost':
          return 'That player sacrifices enchanted creature.';
        case 'returnHostAndAuraToHand':
          return "Return enchanted creature and this Aura to their owners' hands.";
        case 'tapAllDefendingLands':
          return 'Tap all lands defending player controls.';
        case 'pumpHostUntilEot': {
          const p = (effect.power ?? 0) >= 0 ? `+${String(effect.power ?? 0)}` : String(effect.power ?? 0);
          const t =
            (effect.toughness ?? 0) >= 0
              ? `+${String(effect.toughness ?? 0)}`
              : String(effect.toughness ?? 0);
          return `Enchanted creature gets ${p}/${t} until end of turn.`;
        }
      }
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Stitcher's Graft / Shield of the Righteous: equipped or triggering creature doesn't untap during controller's next untap step. */
    schema: z.strictObject({
      kind: z.literal('attachmentHostDoesNotUntapNextTurn'),
      subject: z.enum(['equippedCreature', 'triggeringCreature']),
    }),
    render: () => "It doesn't untap during its controller's next untap step.",
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Lion Sash: exile target card from a graveyard; if it was a permanent card, put a +1/+1 counter on this permanent. */
    schema: z.strictObject({
      kind: z.literal('exileGraveyardCardAndGrowSelf'),
      target: TargetSpecSchema,
    }),
    render: () =>
      'Exile target card from a graveyard. If it was a permanent card, put a +1/+1 counter on this permanent.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCardInAGraveyard'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'counters' },
  }),

  defineEffectKind({
    /** Vampirism / Krovikan Plague: draw a card at the beginning of the next turn's upkeep. */
    schema: z.strictObject({
      kind: z.literal('delayedNextUpkeepDraw'),
    }),
    render: () => "Draw a card at the beginning of the next turn's upkeep.",
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Slab Hammer: you may return a land you control to its owner's hand; if you do, equipped creature gets +2/+2 until EOT. */
    schema: z.strictObject({
      kind: z.literal('optionalReturnLandToPumpEquipped'),
      power: z.int().min(1).max(10),
      toughness: z.int().min(1).max(10),
    }),
    render: (effect) =>
      `You may return a land you control to its owner's hand. If you do, equipped creature gets +${String(effect.power)}/+${String(effect.toughness)} until end of turn.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'pump' },
  }),

  defineEffectKind({
    /** Thunder Lasso / Baseball Bat / Greatsword of Tyr / Mjölnir, Storm Hammer. */
    schema: z.strictObject({
      kind: z.literal('tapDefendingCreatureWithEquipmentBonus'),
      target: TargetSpecSchema,
      putPlusCounterOnEquipped: z.literal(true).optional(),
      putStunCounter: z.literal(true).optional(),
      damageEachOpponentPerTappedCreature: z.literal(true).optional(),
    }),
    render: (effect) => {
      const parts: string[] = [];
      if (effect.putPlusCounterOnEquipped === true) parts.push('Put a +1/+1 counter on equipped creature.');
      parts.push('Tap target creature.');
      if (effect.putStunCounter === true) parts.push('Put a stun counter on it.');
      if (effect.damageEachOpponentPerTappedCreature === true) {
        parts.push(
          'This Equipment deals damage to each opponent equal to the number of tapped creatures that opponent controls.',
        );
      }
      return parts.join(' ');
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature', 'targetCreatureOpponentControls'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Ninja's Blades: draw a card, then discard a card; triggering player loses life equal to discarded card's mana value. */
    schema: z.strictObject({
      kind: z.literal('drawDiscardAndOpponentLosesDiscardedMvLife'),
    }),
    render: () =>
      "Draw a card, then discard a card. That player loses life equal to the discarded card's mana value.",
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'damage' },
  }),

  defineEffectKind({
    /** Chainflail Centipede / Razorfield Ripper / Demonspine Whip / Bronze Cudgels. */
    schema: z.strictObject({
      kind: z.literal('reconfigureOrEquipmentPump'),
      mode: z.enum(['fixedTriggeringCreature', 'energyGainAndPump', 'chosenXPower', 'resolutionsThisTurn']),
      power: z.int().min(0).max(10).optional(),
      toughness: z.int().min(0).max(10).optional(),
    }),
    render: (effect) => {
      switch (effect.mode) {
        case 'fixedTriggeringCreature':
          return `It gets +${String(effect.power ?? 0)}/+${String(effect.toughness ?? 0)} until end of turn.`;
        case 'energyGainAndPump':
          return 'You get {E}, then it gets +X/+X until end of turn, where X is the amount of {E} you have.';
        case 'chosenXPower':
          return 'Equipped creature gets +X/+0 until end of turn.';
        case 'resolutionsThisTurn':
          return 'Until end of turn, equipped creature gets +X/+0, where X is the number of times this ability has resolved this turn.';
      }
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'pump' },
  }),

  defineEffectKind({
    /** Reaper's Scythe: put a soul counter on this Equipment for each player who lost life this turn. */
    schema: z.strictObject({
      kind: z.literal('putSoulCounterPerLifeLossPlayer'),
    }),
    render: () => 'Put a soul counter on this Equipment for each player who lost life this turn.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'counters' },
  }),

  defineEffectKind({
    /** Captain's Claws / Seraphic Greatsword: create a tapped and attacking token on equipped creature attack. */
    schema: z.strictObject({
      kind: z.literal('createAttackingTokenOnEquippedAttack'),
      token: SimpleTokenSpec29bSchema,
      onlyIfAttackingMostLife: z.literal(true).optional(),
    }),
    render: (effect) => `Create ${renderToken29b(effect.token)} that's tapped and attacking.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Destructive Urge: triggering player sacrifices a land of their choice. */
    schema: z.strictObject({
      kind: z.literal('triggeringPlayerSacrificesLand'),
    }),
    render: () => 'That player sacrifices a land of their choice.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'destroy' },
  }),

  defineEffectKind({
    /** Curious Obsession / See Red / Thirsting Axe: end-step conditional sacrifice of self Aura or equipped creature. */
    schema: z.strictObject({
      kind: z.literal('sacrificeAttachmentOrHostUnlessCondition'),
      condition: z.enum(['didntAttackThisTurn', 'equippedDidntDealCombatDamageToCreature']),
    }),
    render: (effect) =>
      effect.condition === 'didntAttackThisTurn'
        ? "If you didn't attack with a creature this turn, sacrifice this Aura."
        : "If equipped creature didn't deal combat damage to a creature this turn, sacrifice it.",
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Sunfire Torch / Spare Dagger: optional sacrifice of attached Equipment to deal N damage to any target. */
    schema: z.strictObject({
      kind: z.literal('sacrificeSelfEquipmentToDealDamage'),
      amount: z.int().min(1).max(10),
      target: TargetSpecSchema,
    }),
    render: (effect) =>
      `Sacrifice attached Equipment. When you do, this creature deals ${String(effect.amount)} damage to any target.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['anyTarget'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'damage' },
  }),

  defineEffectKind({
    /** Stormbeacon Blade: draw a card if you control three or more attacking creatures. */
    schema: z.strictObject({
      kind: z.literal('drawIfThreeOrMoreAttackers'),
    }),
    render: () => 'Draw a card if you control three or more attacking creatures.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
