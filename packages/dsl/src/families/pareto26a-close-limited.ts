/**
 * Pareto 26A general CR-faithful effect family closing DOM Limited to 100%
 * and advancing BNG and M15 Limited sets without duplicating existing primitives.
 */
import { z } from 'zod';
import { CounterKindSchema, counterName } from '../counters';
import { TargetSpecSchema } from '../targets';
import { articleForWord, joinWithAnd, numberWord } from '../text-util';
import { COLOR_WORDS, ColorSchema, KEYWORD_PRINT_NAMES, KeywordSchema } from '../vocabulary';
import { defineEffectKind } from './family';

const noParams = () => [];

const CombatTokenSchema = z.strictObject({
  name: z.string().min(1),
  power: z.int().min(0).max(20),
  toughness: z.int().min(0).max(20),
  colors: z.array(ColorSchema).max(5),
  subtypes: z.array(z.string().min(1)).min(1),
  keywords: z.array(KeywordSchema).max(5),
});

function formatCombatToken(token: z.infer<typeof CombatTokenSchema>): string {
  const colorWord =
    token.colors.length === 0 ? 'colorless' : joinWithAnd(token.colors.map((c) => COLOR_WORDS[c]));
  const kws =
    token.keywords.length === 0
      ? ''
      : ` with ${joinWithAnd(token.keywords.map((k) => KEYWORD_PRINT_NAMES[k]))}`;
  return `a ${String(token.power)}/${String(token.toughness)} ${colorWord} ${token.name} creature token${kws}`;
}

export const pareto26aCloseLimitedFamily = [
  /** CR 608.2h: conditional life gain checking the LKI subtype of the permanent sacrificed as a cost. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('gainLifeIfPaidSacrificeSubtype'),
      subtype: z.string().regex(/^[A-Z][a-z]+$/u),
      amount: z.int().min(1).max(20),
    }),
    render: (effect) =>
      `If ${articleForWord(effect.subtype)} ${effect.subtype} was sacrificed this way, you gain ${String(effect.amount)} life.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** CR 607.2 / 608.2h: grant indestructible until EOT to the creature chosen as this permanent entered. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('grantChosenCreatureIndestructibleUntilEndOfTurn'),
    }),
    render: () => 'The chosen creature gains indestructible until end of turn.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** CR 119.5: set up to one target player's life total to half their starting life total, rounded down. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('setTargetPlayerLifeToHalfStarting'),
      target: TargetSpecSchema,
    }),
    render: () =>
      "Up to one target player's life total becomes half their starting life total, rounded down.",
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPlayer'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  /** CR 119.3 / 121.1: draw cards equal to the life gained by the triggering event. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('drawCardsEqualToLifeGained'),
    }),
    render: () => 'Draw that many cards.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** CR 119.3 / 701.10: for each 1 life lost in the triggering event, exile a controlled permanent or a card from hand or graveyard. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('exileResourcesForLifeLost'),
    }),
    render: () =>
      'For each 1 life you lost, exile a permanent you control or a card from your hand or graveyard.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  /** CR 508.4: return this card from its owner's graveyard to the battlefield tapped and attacking. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('returnSelfFromGraveyardTappedAndAttacking'),
    }),
    render: () => 'Return this card from your graveyard to the battlefield tapped and attacking.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** CR 603.7: schedule destroying all Equipment attached to the triggering creature at end of combat. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('destroyAllEquipmentAttachedToThatCreatureAtEndOfCombat'),
    }),
    render: () => 'Destroy all Equipment attached to that creature at end of combat.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  /** CR 701.7: destroy target creature with power X or less (X bound by activation cost). */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('destroyTargetCreatureWithPowerAtMostX'),
      target: TargetSpecSchema,
    }),
    render: () => 'Destroy target creature with power X or less.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'destroy' },
  }),

  /** CR 122.1 / 603.4: remove a counter from this exiled card; if none remain, return it to the battlefield. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('removeCounterAndReturnFromExileIfNone'),
      counter: CounterKindSchema,
    }),
    render: (effect) => {
      const name = counterName(effect.counter);
      return `Remove ${articleForWord(name)} ${name} counter from it. Then if this card has no ${name} counters on it, return it to the battlefield.`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** CR 607.2a: exile target historic card from your graveyard, linked to this source permanent. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('exileTargetHistoricFromGraveyardLinked'),
      target: TargetSpecSchema,
      printedReminder: z.literal(true).optional(),
    }),
    render: (effect) =>
      `Exile target historic card from your graveyard.${
        effect.printedReminder === true ? ' (Artifacts, legendaries, and Sagas are historic.)' : ''
      }`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCardInYourGraveyard'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** CR 607.2a: exile the top card of your library, linked to this source permanent. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('exileTopLibraryLinked'),
    }),
    render: () => 'Exile the top card of your library.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** CR 603.7: schedule returning the triggering card from its graveyard to its owner's hand at next end step. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('mayReturnTriggeringCardToHandAtNextEndStep'),
    }),
    render: () => "Return that card to its owner's hand at the beginning of the next end step.",
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** CR 120.3: deal N damage to target player and each creature and planeswalker they control. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('dealDamageToTargetPlayerAndTheirCreaturesAndPlaneswalkers'),
      target: TargetSpecSchema,
      amount: z.int().min(1).max(20),
    }),
    render: (effect, ctx) => {
      const actor = ctx.cardName.includes(',') ? ctx.cardName.split(',')[0]! : ctx.cardName;
      return `${actor} deals ${String(effect.amount)} damage to target player and each creature and planeswalker they control.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPlayer'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  // ---- BNG & M15 CR-faithful primitives ----

  /** CR 608.2c / 611.2a: return target creature card from a graveyard under your control with indestructible (Fated Return). */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('returnTargetCreatureFromGraveyardIndestructible'),
      target: TargetSpecSchema,
    }),
    render: () =>
      'Put target creature card from a graveyard onto the battlefield under your control. It gains indestructible.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCardInAGraveyard'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** CR 701.7: if the targeted creature has `subtype`, destroy it (Eye Gouge). */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('destroyTargetIfSubtype'),
      subtype: z.string().regex(/^[A-Z][a-z]+$/u),
      target: TargetSpecSchema,
    }),
    render: (effect) => `If it's ${articleForWord(effect.subtype)} ${effect.subtype}, destroy it.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['thatCreature', 'targetCreature'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  /** CR 701.21a: tap X target creatures (Glimpse the Sun God). */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('tapXTargetCreatures'),
    }),
    render: () => 'Tap X target creatures.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  /** CR 702.16: target creature you control gains protection from creatures opponents control until EOT (Crypsis). */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('grantProtectionFromOpponentsCreaturesUntilEndOfTurn'),
      target: TargetSpecSchema,
    }),
    render: () =>
      'Target creature you control gains protection from creatures your opponents control until end of turn.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreatureYouControl'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'pump' },
  }),

  /** CR 118.12: source deals N damage to triggering opponent unless they sacrifice a creature (Mogis). */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('dealDamageUnlessOpponentSacrificesCreature'),
      amount: z.int().min(1).max(20),
    }),
    render: (effect, ctx) => {
      const actor = ctx.cardName.includes(',') ? ctx.cardName.split(',')[0]! : ctx.cardName;
      return `${actor} deals ${String(effect.amount)} damage to that player unless they sacrifice a creature of their choice.`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  /** CR 603.7: pump target creature +P/+T, grant trample, and grant combat-damage card draw until EOT (Hunter's Prowess). */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pumpGrantTrampleAndCombatDamageDrawUntilEndOfTurn'),
      target: TargetSpecSchema,
      power: z.int().min(0).max(20),
      toughness: z.int().min(0).max(20),
    }),
    render: (effect) =>
      `Until end of turn, target creature gets +${String(effect.power)}/+${String(effect.toughness)} and gains trample and "Whenever this creature deals combat damage to a player, draw that many cards."`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'pump' },
  }),

  /** CR 508.4: create a creature token that's attacking (Brimaz). */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('createAttackingToken'),
      token: CombatTokenSchema,
    }),
    render: (effect) => `Create ${formatCombatToken(effect.token)} that's attacking.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** CR 509.6: create a creature token that's blocking the triggering creature (Brimaz). */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('createBlockingToken'),
      token: CombatTokenSchema,
    }),
    render: (effect) => `Create ${formatCombatToken(effect.token)} that's blocking that creature.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** CR 608.2c: return X creature cards (optionally MV <= cap) from your graveyard to the battlefield (Champion of Stray Souls, Return to the Ranks). */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('returnXTargetCreaturesFromGraveyard'),
      maxManaValue: z.int().min(0).max(20).optional(),
    }),
    render: (effect) =>
      effect.maxManaValue === undefined
        ? 'Return X target creature cards from your graveyard to the battlefield.'
        : `Return X target creature cards with mana value ${String(effect.maxManaValue)} or less from your graveyard to the battlefield.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** Put this card from your graveyard on top of your library (Champion of Stray Souls). */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('putSelfFromGraveyardOnTopOfLibrary'),
    }),
    render: () => 'Put this card from your graveyard on top of your library.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** CR 702.104b: grant source haste and "When this creature dies, return it to its owner's hand." (Flame-Wreathed Phoenix). */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('grantHasteAndDeathReturnToHand'),
    }),
    render: () => 'It gains haste and "When this creature dies, return it to its owner\'s hand."',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** CR 118.9: you may cast an instant or sorcery spell from your hand without paying its mana cost (Oracle of Bones). */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('mayCastInstantOrSorceryFromHandFree'),
    }),
    render: () => 'You may cast an instant or sorcery spell from your hand without paying its mana cost.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** CR 613.1f: grant a tap activated ability until EOT to target creature or creatures you control (Retraction Helix, Lightning Volley). */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('grantTapAbilityUntilEndOfTurn'),
      recipient: z.enum(['targetCreature', 'creaturesYouControl']),
      abilityKind: z.enum(['pingAnyTarget', 'bounceNonlandPermanent']),
      target: TargetSpecSchema,
    }),
    render: (effect) => {
      const subject =
        effect.recipient === 'targetCreature' ? 'target creature gains' : 'creatures you control gain';
      const body =
        effect.abilityKind === 'pingAnyTarget'
          ? '"{T}: This creature deals 1 damage to any target."'
          : '"{T}: Return target nonland permanent to its owner\'s hand."';
      return `Until end of turn, ${subject} ${body}`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature', 'noTarget'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** CR 119.3 / 122.1: put counters equal to triggering life gained on this creature (Sunbond). */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('putCountersEqualToLifeGained'),
      counter: CounterKindSchema,
    }),
    render: (effect) => `Put that many ${counterName(effect.counter)} counters on this creature.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** If you control a creature of `color`, draw a card, then discard a card (Statute of Denial). */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('drawThenDiscardIfControlColoredCreature'),
      color: ColorSchema,
    }),
    render: (effect) =>
      `If you control a ${COLOR_WORDS[effect.color]} creature, draw a card, then discard a card.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** Sacrifice source unless you return another creature you control to its owner's hand (Quickling). */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('sacrificeSelfUnlessReturnAnotherCreature'),
    }),
    render: () => "Sacrifice it unless you return another creature you control to its owner's hand.",
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  /** Exile target creature card from a graveyard; gain life equal to its toughness (Rotfeaster Maggot). */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('exileTargetCreatureFromGraveyardAndGainItsToughnessLife'),
      target: TargetSpecSchema,
    }),
    render: () =>
      "Exile target creature card from a graveyard. You gain life equal to that card's toughness.",
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCardInAGraveyard'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** CR 603.7: return this card to the battlefield tapped under its owner's control at the beginning of their next upkeep (Phytotitan). */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('returnSelfTappedAtOwnersNextUpkeep'),
    }),
    render: () =>
      "Return it to the battlefield tapped under its owner's control at the beginning of their next upkeep.",
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** Draw a card for each color among permanents you control (Soul of Ravnica). */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('drawCardPerColorAmongControlledPermanents'),
    }),
    render: () => 'Draw a card for each color among permanents you control.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** Deal N damage to target player or planeswalker and N damage to up to one creature they control (Soul of Shandalar). */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('dealDamageToPlayerOrPlaneswalkerAndTheirCreature'),
      target: TargetSpecSchema,
      amount: z.int().min(1).max(20),
      pronoun: z.enum(['thisCreature', 'it']).optional(),
    }),
    render: (effect) => {
      const sub = effect.pronoun === 'it' ? 'It' : 'This creature';
      return `${sub} deals ${String(effect.amount)} damage to target player or planeswalker and ${String(effect.amount)} damage to up to one target creature that player or that planeswalker's controller controls.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPlayerOrPlaneswalker'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  /** Put a creature card of `subtype` from your hand onto the battlefield tapped and attacking (Preeminent Captain). */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('putSubtypeCreatureFromHandTappedAndAttacking'),
      subtype: z.string().regex(/^[A-Z][a-z]+$/u),
    }),
    render: (effect) =>
      `Put ${articleForWord(effect.subtype)} ${effect.subtype} creature card from your hand onto the battlefield tapped and attacking.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** Draw a card unless target opponent sacrifices a creature or pays N life (Indulgent Tormentor). */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('drawUnlessOpponentSacrificesCreatureOrPaysLife'),
      target: TargetSpecSchema,
      life: z.int().min(1).max(20),
    }),
    render: (effect) =>
      `Draw a card unless target opponent sacrifices a creature of their choice or pays ${String(effect.life)} life.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetOpponent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** Reveal cards from top of library until a nonlegendary creature card; put it onto battlefield, rest bottom random (Jalira). */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('polymorphNonlegendaryCreature'),
    }),
    render: () =>
      'Reveal cards from the top of your library until you reveal a nonlegendary creature card. Put that card onto the battlefield and the rest on the bottom of your library in a random order.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** Search library for a creature card with MV equal to number of `counter` counters on source, put onto battlefield, shuffle (Yisan). */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('searchLibraryCreatureWithMvEqualToCounters'),
      counter: CounterKindSchema,
    }),
    render: (effect, ctx) => {
      const actor = ctx.cardName.includes(',') ? ctx.cardName.split(',')[0]! : ctx.cardName;
      return `Search your library for a creature card with mana value equal to the number of ${counterName(effect.counter)} counters on ${actor}, put it onto the battlefield, then shuffle.`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** Deal N damage to each creature without flying defending player controls (Siege Dragon). */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('dealDamageToOpponentNonFlyingCreatures'),
      amount: z.int().min(1).max(20),
    }),
    render: (effect) =>
      `It deals ${String(effect.amount)} damage to each creature without flying that player controls.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  /** Look at top two cards of your library; put one into your graveyard (Jace, the Living Guildpact). */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('lookTopTwoOneToGraveyardRestTop'),
    }),
    render: () => 'Look at the top two cards of your library. Put one of them into your graveyard.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** Each player shuffles their hand and graveyard into their library; you draw N cards (Jace -8). */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('eachPlayerShufflesHandAndGraveyardDrawN'),
      drawCount: z.int().min(1).max(20),
    }),
    render: (effect) =>
      `Each player shuffles their hand and graveyard into their library. You draw ${numberWord(effect.drawCount)} cards.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** Untap up to N target permanents of `subtype` (Nissa, Worldwaker +1). */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('untapUpToNTargetSubtypes'),
      count: z.int().min(1).max(10),
      subtype: z.string().regex(/^[A-Z][a-z]+$/u),
    }),
    render: (effect) => `Untap up to ${numberWord(effect.count)} target ${effect.subtype}s.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** Search library for any number of basic land cards, put onto battlefield, shuffle; animate as 4/4 Elemental creatures with trample (Nissa -7). */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('searchBasicLandsAndAnimate'),
      power: z.int().min(1).max(20),
      toughness: z.int().min(1).max(20),
    }),
    render: (effect) =>
      `Search your library for any number of basic land cards, put them onto the battlefield, then shuffle. Those lands become ${String(effect.power)}/${String(effect.toughness)} Elemental creatures with trample. They're still lands.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** CR 701.5: counter the triggering spell or ability unless its controller pays generic mana (Diffusion Sliver). */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('counterTriggeringSpellOrAbilityUnlessGeneric'),
      generic: z.int().min(1).max(10),
    }),
    render: (effect) =>
      `Counter that spell or ability unless its controller pays {${String(effect.generic)}}.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
] as const;
