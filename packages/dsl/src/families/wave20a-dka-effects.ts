import { z } from 'zod';
import { CardFilterSchema } from '../card-filter';
import { ConditionSchema } from '../condition';
import { CounterKindSchema, counterName } from '../counters';
import { TargetSpecSchema } from '../targets';
import { capitalize, englishPlural, numberWord, withArticle } from '../text-util';
import { COLOR_WORDS, ColorSchema, KeywordSchema } from '../vocabulary';
import { defineEffectKind } from './family';

const SimpleTokenSpecSchema = z.strictObject({
  name: z.string().min(1).max(40),
  power: z.int().min(0).max(20),
  toughness: z.int().min(1).max(20),
  colors: z.array(ColorSchema).max(5),
  subtypes: z.array(z.string().min(1).max(40)).min(1).max(4),
  keywords: z.array(KeywordSchema).max(6),
});

function pluralCardFilterPhrase(phrase: string): string {
  const withoutArticle = phrase.replace(/^an? /u, '');
  return withoutArticle.replace(/ card\b/u, ' cards');
}

export const wave20aDkaEffectsFamily = [
  defineEffectKind({
    /** CR 120.3: targeted creature deals damage to itself equal to its power (Wrack with Madness). */
    schema: z.strictObject({
      kind: z.literal('selfDamageEqualToPower'),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      `${capitalize(ctx.who(effect.target))} deals damage to itself equal to its power.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'destroy' },
  }),

  defineEffectKind({
    /** Discard every card in your hand, then draw that many cards (Shattered Perception). */
    schema: z.strictObject({
      kind: z.literal('discardHandThenDrawThatMany'),
    }),
    render: () => 'Discard all the cards in your hand, then draw that many cards.',
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Return one uniformly random matching card from your graveyard to your hand (Haunted Fengraf). */
    schema: z.strictObject({
      kind: z.literal('returnRandomCardFromGraveyardToHand'),
      filter: CardFilterSchema,
    }),
    render: (effect, ctx) =>
      `Return ${ctx.cardFilterPhrase(effect.filter)} at random from your graveyard to your hand.`,
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** CR 506.4: remove a targeted or retained creature from combat (Hollowhenge Spirit). */
    schema: z.strictObject({
      kind: z.literal('removeFromCombat'),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) => `Remove ${ctx.who(effect.target)} from combat.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature', 'triggeringCreature'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'tap' },
  }),

  defineEffectKind({
    /** Reveal top card; if it matches filter remove retained attacker from combat; put revealed card on bottom (Lost in the Woods). */
    schema: z.strictObject({
      kind: z.literal('revealTopIfMatchingRemoveFromCombat'),
      filter: CardFilterSchema,
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      `Reveal the top card of your library. If it's ${ctx.cardFilterPhrase(effect.filter)}, remove that creature from combat. Then put the revealed card on the bottom of your library.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['triggeringCreature'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Exile all nonland permanents target player controls, returning them at the next end step (Sudden Disappearance). */
    schema: z.strictObject({
      kind: z.literal('exileControlledNonlandsReturnAtNextEndStep'),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      `Exile all nonland permanents ${ctx.who(effect.target)} controls. Return the exiled cards to the battlefield under their owner's control at the beginning of the next end step.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPlayer'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Return all matching cards from your graveyard to the battlefield tapped, optionally destroying all creatures of a subtype (Zombie Apocalypse). */
    schema: z.strictObject({
      kind: z.literal('returnAllMatchingFromGraveyardTapped'),
      filter: CardFilterSchema,
      thenDestroySubtype: z.string().min(1).max(40).optional(),
    }),
    render: (effect, ctx) => {
      const plural = pluralCardFilterPhrase(ctx.cardFilterPhrase(effect.filter));
      const base = `Return all ${plural} from your graveyard to the battlefield tapped`;
      return effect.thenDestroySubtype === undefined
        ? `${base}.`
        : `${base}, then destroy all ${englishPlural(effect.thenDestroySubtype)}.`;
    },
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Target creature an opponent controls deals its power to each other creature that player controls, then each retaliates (Alpha Brawl). */
    schema: z.strictObject({
      kind: z.literal('creatureBrawlWithControllerOthers'),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      `${capitalize(ctx.who(effect.target))} deals damage equal to its power to each other creature that player controls, then each of those creatures deals damage equal to its power to that creature.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreatureOpponentControls'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'destroy' },
  }),

  defineEffectKind({
    /** Source deals fixed damage to the player or planeswalker that the retained attacking creature is attacking (Hellrider). */
    schema: z.strictObject({
      kind: z.literal('dealDamageToAttackedPlayerOrPlaneswalker'),
      amount: z.int().min(1).max(20),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      `${ctx.sourceKind === 'creature' ? 'This creature' : ctx.cardName} deals ${String(effect.amount)} damage to the player or planeswalker it's attacking.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['triggeringCreature'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** CR 120.3: retained damaged creature deals that much damage to its controller (Spiteful Shadows). */
    schema: z.strictObject({
      kind: z.literal('triggeringCreatureDealsTriggeringDamageToController'),
      amount: z.union([
        z.int().min(1).max(20),
        z.strictObject({ kind: z.literal('triggeringDamageAmount') }),
      ]),
      target: TargetSpecSchema,
    }),
    render: () => 'It deals that much damage to its controller.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['triggeringCreature'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Target player discards N cards, or if a condition holds, reveals hand and you choose N cards to discard instead (Gruesome Discovery). */
    schema: z.strictObject({
      kind: z.literal('discardOrChooseFromRevealedHandIf'),
      count: z.int().min(1).max(4),
      target: TargetSpecSchema,
      insteadIf: z.strictObject({
        condition: ConditionSchema,
        abilityWord: z.string().min(1).optional(),
      }),
    }),
    render: (effect, ctx) => {
      const cards = effect.count === 1 ? 'a card' : `${numberWord(effect.count)} cards`;
      const lead = effect.insteadIf.abilityWord === undefined ? '' : `${effect.insteadIf.abilityWord} — `;
      return `${capitalize(ctx.who(effect.target))} discards ${cards}.\n${lead}If ${ctx.conditionPhrase(effect.insteadIf.condition)}, instead that player reveals their hand, you choose ${cards} from it, then that player discards ${effect.count === 1 ? 'that card' : 'those cards'}.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPlayer', 'targetOpponent'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Aura trigger: may look at top N cards of library, may put a creature sharing a type with enchanted creature onto battlefield, rest on bottom (Call to the Kindred). */
    schema: z.strictObject({
      kind: z.literal('lookTopPutSharingCreatureTypeWithEnchantedOntoBattlefield'),
      count: z.int().min(1).max(7),
    }),
    render: (effect) => {
      const cards = effect.count === 1 ? 'card' : `${numberWord(effect.count)} cards`;
      return `Look at the top ${cards} of your library. If you do, you may put a creature card that shares a creature type with enchanted creature from among them onto the battlefield, then you put the rest of those cards on the bottom of your library in any order.`;
    },
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Curse Aura trigger: deals damage to enchanted player equal to the number of Curses attached to them (Curse of Thirst). */
    schema: z.strictObject({
      kind: z.literal('dealDamageToEnchantedPlayerPerCurse'),
    }),
    render: () => 'This Aura deals damage to that player equal to the number of Curses attached to them.',
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Curse Aura trigger: each other player may copy the triggering instant or sorcery spell and choose new targets (Curse of Echoes). */
    schema: z.strictObject({
      kind: z.literal('eachOtherPlayerMayCopyTriggeringSpell'),
    }),
    render: () =>
      'Each other player may copy that spell and may choose new targets for the copy they control.',
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Curse Aura upkeep trigger: search library for a Curse with a different name than Curses attached to enchanted player, attach it, shuffle (Curse of Misfortunes). */
    schema: z.strictObject({
      kind: z.literal('searchLibraryForDistinctCurseAttachToEnchantedPlayer'),
    }),
    render: () =>
      "Search your library for a Curse card that doesn't have the same name as a Curse attached to enchanted player, put it onto the battlefield attached to that player, then shuffle.",
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Upkeep toll: sacrifice a creature of a named subtype; if you can't, tap this creature and it deals N damage to you (Archdemon of Greed). */
    schema: z.strictObject({
      kind: z.literal('sacrificeSubtypeOrTapAndDamageYou'),
      subtype: z.string().min(1).max(40),
      damage: z.int().min(1).max(20),
    }),
    render: (effect) =>
      `Sacrifice a ${effect.subtype}. If you can't, tap this creature and it deals ${String(effect.damage)} damage to you.`,
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Destroy target artifact; if put into a graveyard this way, this creature deals N damage to its controller (Werewolf Ransacker). */
    schema: z.strictObject({
      kind: z.literal('destroyTargetArtifactAndDamageControllerIfPutInGraveyard'),
      damage: z.int().min(1).max(20),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      `Destroy ${ctx.who(effect.target)}. If that artifact is put into a graveyard this way, this creature deals ${String(effect.damage)} damage to that artifact's controller.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPermanent'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'destroy' },
  }),

  defineEffectKind({
    /** Transform this permanent and attach it to target creature that player controls (Soul Seizer). */
    schema: z.strictObject({
      kind: z.literal('transformSelfAndAttachToTargetCreatureControlledByTriggeringPlayer'),
      target: TargetSpecSchema,
    }),
    render: () => 'Transform it. If you do, attach it to target creature that player controls.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'destroy' },
  }),

  defineEffectKind({
    /** Retained triggering creature deals damage equal to its power to any target (Flayer of the Hatebound). */
    schema: z.strictObject({
      kind: z.literal('triggeringCreatureDealsPowerDamage'),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) => `That creature deals damage equal to its power to ${ctx.who(effect.target)}.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['anyTarget'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'destroy' },
  }),

  defineEffectKind({
    /** Look at top X cards where X is counters removed to pay cost; put one into hand and rest on bottom (Jar of Eyeballs). */
    schema: z.strictObject({
      kind: z.literal('lookTopRemovedCountersPutOneHandRestBottom'),
      counter: CounterKindSchema,
    }),
    render: (effect) =>
      `Look at the top X cards of your library, where X is the number of ${counterName(effect.counter)} counters removed this way. Put one of them into your hand and the rest on the bottom of your library in any order.`,
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** CR 607.2a: return all (or creature) cards exiled with the source to the battlefield under their owners' control (Helvault, Endless Sands). */
    schema: z.strictObject({
      kind: z.literal('returnLinkedExileToBattlefieldUnderOwnersControl'),
      creaturesOnly: z.literal(true).optional(),
      printedSourceReference: z.literal('thisLand').optional(),
    }),
    render: (effect) =>
      effect.creaturesOnly === true && effect.printedSourceReference === 'thisLand'
        ? "Return each creature card exiled with this land to the battlefield under its owner's control."
        : "Return all cards exiled with it to the battlefield under their owners' control.",
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Sacrifice a nontoken creature; create X copies of a token where X is the sacrificed creature's toughness (Feed the Pack). */
    schema: z.strictObject({
      kind: z.literal('sacrificeNontokenCreatureCreateTokensEqualToToughness'),
      token: SimpleTokenSpecSchema,
    }),
    render: (effect) => {
      const color = effect.token.colors.map((c) => COLOR_WORDS[c]).join(' and ');
      return `Sacrifice a nontoken creature. If you do, create X ${String(effect.token.power)}/${String(effect.token.toughness)} ${color} ${effect.token.name} creature tokens, where X is the sacrificed creature's toughness.`;
    },
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Destroy up to N target creatures and/or other planeswalkers; return each card put into a graveyard this way under your control (Sorin, Lord of Innistrad). */
    schema: z.strictObject({
      kind: z.literal('destroyUpToTargetCreaturesOrOtherPlaneswalkersReturnUnderYourControl'),
      maxTargets: z.int().min(1).max(6),
      target: TargetSpecSchema,
    }),
    render: (effect) =>
      `Destroy up to ${numberWord(effect.maxTargets)} target creatures and/or other planeswalkers. Return each card put into a graveyard this way to the battlefield under your control.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPermanent'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'destroy' },
  }),

  defineEffectKind({
    /** Counter target spell; you may cast a spell sharing a card type with it from your hand without paying its mana cost (Counterlash). */
    schema: z.strictObject({
      kind: z.literal('counterSpellMayCastSharingCardTypeFromHandFree'),
    }),
    render: () =>
      'Counter target spell. You may cast a spell that shares a card type with it from your hand without paying its mana cost.',
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Triggering player exiles a card from their hand; you may play that card for as long as it remains exiled (Fiend of the Shadows). */
    schema: z.strictObject({
      kind: z.literal('triggeringPlayerExilesCardFromHandYouMayPlayWhileExiled'),
    }),
    render: () =>
      'That player exiles a card from their hand. You may play that card for as long as it remains exiled.',
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** You may cast target creature card in a graveyard this turn; when you cast it this turn, this creature gains its activated abilities until end of turn (Havengul Lich). */
    schema: z.strictObject({
      kind: z.literal('mayCastTargetGraveyardCreatureGainActivatedAbilitiesThisTurn'),
      target: TargetSpecSchema,
    }),
    render: () =>
      'You may cast target creature card in a graveyard this turn. When you cast it this turn, this creature gains all activated abilities of that card until end of turn.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCardInAGraveyard'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Exile target creature card from your graveyard; create a token copy with an added subtype and exile it at the next end step (Séance). */
    schema: z.strictObject({
      kind: z.literal('exileTargetGraveyardCreatureCreateTokenCopyWithSubtypeExileAtEndStep'),
      target: TargetSpecSchema,
      addedSubtype: z.string().regex(/^[A-Z][a-z]+$/u),
    }),
    render: (effect) =>
      `Exile target creature card from your graveyard. If you do, create a token that's a copy of that card, except it's ${withArticle(effect.addedSubtype)} in addition to its other types. Exile it at the beginning of the next end step.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCardInYourGraveyard'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
