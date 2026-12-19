/**
 * Pareto 26B general CR-faithful effect family for Auras, Equipment, and
 * Enchant-Player Curses:
 * - `redirectControllerAndPermanentsDamageToEnchantedThisTurn` (Saving Grace)
 * - `putCountersEqualToLifeGainedOnSelf` (Sunbond, Light of Promise)
 * - `createTokenAndAttachSelf` (Giant's Amulet, Ancestral Blade, Dwarven Hammer,
 *   Hook Swords, Kyoshi Battle Fan, Midnight Angel Armor, Foot Chopper, Stalactite Dagger)
 * - `attachSelfToTriggeringCreature` (Hero's Blade, Stormrider Rig, Sai of the Shinobi,
 *   Ronin Warclub, Sword of the Meek)
 * - `attachTriggeringEquipmentToTargetCreature` (Hammer of Nazahn)
 * - `sacrificeUnattachedHost` (Grafted Wargear, Stitcher's Graft)
 * - `enchantedPlayerSacrificeOrLoseLife` (Cruel Reality)
 * - `enchantedPlayerTorment` (Torment of Scarabs)
 * - `millEnchantedPlayerForGraveyardThisTurn` (Fraying Sanity)
 * - `enchantedPlayerRevealUntilCreatureToYourBattlefield` (Curse of Unbinding)
 * - `curseAttackedSharedReward` (Curse of Disturbance, Curse of Bounty, Curse of Vitality,
 *   Curse of Verbosity, Curse of Opulence)
 * - `curseAttackingPlayerMayAction` (Curse of Inertia, Curse of Shallow Graves, Curse of Chaos)
 * - `curseCreatureAttackedReward` (Curse of the Forsaken, Curse of Predation)
 * - `cursePlayerLosesReward` (Curse of Vengeance)
 * - `curseCreateDecayedZombie` (Curse of the Restless Dead)
 * - `enchantedPlayerLosesLifeAndYouGainLife` (Trespasser's Curse, Curse of Fool's Wisdom)
 * - `returnEnchantedCreatureToBattlefieldUnderYourControl` (Shade's Form, Minion's Return,
 *   Fool's Demise, Necrogen Communion)
 * - `enchantedControllerLosesLifeEqualToHostToughness` (Banewasp Affliction)
 * - `returnEnchantedCreatureAndAurasToHand` (Mark of Eviction, Disappear)
 * - `createTokenCopyOfAttachmentOrHost` (Bloodforged Battle-Axe, Followed Footsteps)
 * - `createTokensEqualToCombatDamage` (Pollenbright Wings)
 * - `equippedCreatureDealsPowerDamageToTarget` (Fiendlash)
 * - `exileHostAndAurasUntilEndStep` (Flickerform)
 * - `returnAuraToBattlefieldAtNextEndStep` (Ghoulish Impetus)
 * - `sacrificeSelfOrReturnLand` (Vapor Snare)
 * - `enchantedCreatureAttacksThisTurnIfAble` (Nettling Curse)
 * - `gainControlAndUntapEnchantedUntilEndOfTurn` (Frenzied Fugue)
 * - `enchantedPlayerDrawsAdditionalCards` (Curse of Obsession)
 * - `enchantedPlayerDiscardsHand` (Curse of Obsession)
 * - `exileDyingHostAndCreateToken` (Curse of Clinging Webs)
 * - `dealDamageToEnchantedPlayer` (Curse of Shaken Faith)
 */
import { z } from 'zod';
import { formatManaCost, ManaCostSchema } from '../mana';
import { TargetSpecSchema } from '../targets';
import {
  CardKindSchema,
  COLOR_WORDS,
  ColorSchema,
  KEYWORD_PRINT_NAMES,
  KeywordSchema,
  SUBTYPE_PATTERN,
} from '../vocabulary';
import { defineEffectKind } from './family';

const noParams = () => [];

const AttachmentTokenProfileSchema = z.strictObject({
  power: z.int().min(0).max(20),
  toughness: z.int().min(0).max(20),
  colors: z.array(ColorSchema).max(5),
  subtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).min(1).max(3),
  keywords: z.array(KeywordSchema).max(3).default([]),
  changeling: z.literal(true).optional(),
});

function renderAttachmentToken(spec: z.infer<typeof AttachmentTokenProfileSchema>): string {
  const colorText =
    spec.colors.length === 0 ? 'colorless' : spec.colors.map((c) => COLOR_WORDS[c]).join(' and ');
  const kwList: string[] = spec.keywords.map((k) => KEYWORD_PRINT_NAMES[k]);
  if (spec.changeling === true) kwList.push('changeling');
  const keywordText = kwList.length === 0 ? '' : ` with ${kwList.join(' and ')}`;
  return `a ${spec.power}/${spec.toughness} ${colorText} ${spec.subtypes.join(' ')} creature token${keywordText}`;
}

export const pareto26bAurasEquipmentFamily = [
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('redirectControllerAndPermanentsDamageToEnchantedThisTurn'),
    }),
    render: () =>
      'All damage that would be dealt this turn to you and permanents you control is dealt to enchanted creature instead.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('putCountersEqualToLifeGainedOnSelf'),
    }),
    render: () => 'Put that many +1/+1 counters on this creature.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'counters' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('createTokenAndAttachSelf'),
      token: AttachmentTokenProfileSchema,
      payMana: ManaCostSchema.optional(),
    }),
    render: (effect) => {
      const tokenText = renderAttachmentToken(effect.token);
      if (effect.payMana !== undefined) {
        return `You may pay ${formatManaCost(effect.payMana)}. If you do, create ${tokenText}, then attach this Equipment to it.`;
      }
      return `Create ${tokenText}, then attach this Equipment to it.`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('attachSelfToTriggeringCreature'),
      fromGraveyard: z.literal(true).optional(),
    }),
    render: (effect) =>
      effect.fromGraveyard === true
        ? 'Return this card from your graveyard to the battlefield, then attach it to that creature.'
        : 'Attach this Equipment to it.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('attachTriggeringEquipmentToTargetCreature'),
      target: TargetSpecSchema,
    }),
    render: () => 'Attach that Equipment to target creature you control.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreatureYouControl'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('sacrificeUnattachedHost'),
    }),
    render: () => 'Sacrifice that permanent.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('enchantedPlayerSacrificeOrLoseLife'),
      cardTypes: z.array(CardKindSchema).min(1).max(3),
      lifeLoss: z.int().min(1).max(20),
    }),
    render: (effect) => {
      const types = effect.cardTypes.join(' or ');
      return `That player sacrifices a ${types} of their choice. If the player can't, they lose ${String(effect.lifeLoss)} life.`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'damage' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('enchantedPlayerTorment'),
      lifeLoss: z.int().min(1).max(20),
    }),
    render: (effect) =>
      `That player loses ${String(effect.lifeLoss)} life unless they sacrifice a nonland permanent of their choice or discard a card.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'damage' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('millEnchantedPlayerForGraveyardThisTurn'),
    }),
    render: () =>
      'Enchanted player mills X cards, where X is the number of cards put into their graveyard from anywhere this turn.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('enchantedPlayerRevealUntilCreatureToYourBattlefield'),
    }),
    render: () =>
      'That player reveals cards from the top of their library until they reveal a creature card. Put that card onto the battlefield under your control. That player puts the rest of the revealed cards into their graveyard.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('curseAttackedSharedReward'),
      reward: z.enum(['zombie22', 'untapNonlands', 'gainLife2', 'draw1', 'gold']),
    }),
    render: (effect) => {
      switch (effect.reward) {
        case 'zombie22':
          return 'Create a 2/2 black Zombie creature token. Each opponent attacking that player does the same.';
        case 'untapNonlands':
          return 'Untap all nonland permanents you control. Each opponent attacking that player untaps all nonland permanents they control.';
        case 'gainLife2':
          return 'You gain 2 life. Each opponent attacking that player does the same.';
        case 'draw1':
          return 'You draw a card. Each opponent attacking that player does the same.';
        case 'gold':
          return 'Create a Gold token. Each opponent attacking that player does the same.';
      }
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('curseAttackingPlayerMayAction'),
      action: z.enum(['tapOrUntapTarget', 'tappedZombie22', 'discardToDraw']),
      target: TargetSpecSchema.optional(),
    }),
    render: (effect) => {
      switch (effect.action) {
        case 'tapOrUntapTarget':
          return 'That attacking player may tap or untap target permanent of their choice.';
        case 'tappedZombie22':
          return 'That attacking player may create a tapped 2/2 black Zombie creature token.';
        case 'discardToDraw':
          return 'That attacking player may discard a card. If the player does, they draw a card.';
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPermanent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('curseCreatureAttackedReward'),
      reward: z.enum(['gainLife1', 'plusOneCounter']),
    }),
    render: (effect) =>
      effect.reward === 'gainLife1' ? 'Its controller gains 1 life.' : 'Put a +1/+1 counter on it.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('cursePlayerLosesReward'),
    }),
    render: () => 'You gain X life and draw X cards, where X is the number of spite counters on this Aura.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('curseCreateDecayedZombie'),
    }),
    render: () =>
      "You create a 2/2 black Zombie creature token with decayed. (It can't block. When it attacks, sacrifice it at end of combat.)",
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('enchantedPlayerLosesLifeAndYouGainLife'),
      amount: z.int().min(1).max(20),
      pronoun: z.enum(['thatPlayer', 'they']).optional(),
    }),
    render: (effect) => {
      const subject = effect.pronoun === 'they' ? 'They' : 'That player';
      return `${subject} lose${effect.pronoun === 'they' ? '' : 's'} ${String(effect.amount)} life and you gain ${String(effect.amount)} life.`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'damage' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('returnEnchantedCreatureToBattlefieldUnderYourControl'),
    }),
    render: () => 'Return that card to the battlefield under your control.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('enchantedControllerLosesLifeEqualToHostToughness'),
    }),
    render: () => "That creature's controller loses life equal to its toughness.",
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'damage' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('returnEnchantedCreatureAndAurasToHand'),
      allAuras: z.literal(true).optional(),
    }),
    render: (effect) =>
      effect.allAuras === true
        ? "Return enchanted creature and all Auras attached to that creature to their owners' hands."
        : "Return enchanted creature and this Aura to their owners' hands.",
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('createTokenCopyOfAttachmentOrHost'),
      subject: z.enum(['selfEquipment', 'enchantedCreature']),
    }),
    render: (effect) =>
      effect.subject === 'selfEquipment'
        ? "Create a token that's a copy of this Equipment."
        : "Create a token that's a copy of enchanted creature.",
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('createTokensEqualToCombatDamage'),
      token: AttachmentTokenProfileSchema,
    }),
    render: (effect) => {
      const colorText =
        effect.token.colors.length === 0
          ? 'colorless'
          : effect.token.colors.map((c) => COLOR_WORDS[c]).join(' and ');
      return `Create that many ${effect.token.power}/${effect.token.toughness} ${colorText} ${effect.token.subtypes.join(' ')} creature tokens.`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('equippedCreatureDealsPowerDamageToTarget'),
      target: TargetSpecSchema,
    }),
    render: () => 'It deals damage equal to its power to target player or planeswalker.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPlayerOrPlaneswalker', 'anyTarget'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'damage' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('exileHostAndAurasUntilEndStep'),
    }),
    render: () =>
      "Exile enchanted creature and all Auras attached to it. At the beginning of the next end step, return that card to the battlefield under its owner's control. If you do, return the other cards exiled this way to the battlefield under their owners' control attached to that creature.",
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('returnAuraToBattlefieldAtNextEndStep'),
    }),
    render: () => 'Return this card to the battlefield at the beginning of the next end step.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('sacrificeSelfOrReturnLand'),
    }),
    render: () => "Sacrifice this Aura unless you return a land you control to its owner's hand.",
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('enchantedCreatureAttacksThisTurnIfAble'),
    }),
    render: () => 'Enchanted creature attacks this turn if able.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('gainControlAndUntapEnchantedUntilEndOfTurn'),
    }),
    render: () =>
      'Gain control of enchanted permanent until end of turn. Untap that permanent. It gains haste until end of turn.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('enchantedPlayerDrawsAdditionalCards'),
      count: z.int().min(1).max(5),
    }),
    render: (effect) => `That player draws ${String(effect.count)} additional cards.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('enchantedPlayerDiscardsHand'),
    }),
    render: () => 'That player discards their hand.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('exileDyingHostAndCreateToken'),
      token: AttachmentTokenProfileSchema,
    }),
    render: (effect) => `Exile it and you create ${renderAttachmentToken(effect.token)}.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('dealDamageToEnchantedPlayer'),
      amount: z.int().min(1).max(20),
    }),
    render: (effect) => `This Aura deals ${String(effect.amount)} damage to them.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'damage' },
  }),
] as const;
