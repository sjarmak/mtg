import { z } from 'zod';
import { SpellFilterSchema, TargetFilterSchema, TargetSpecSchema } from '../targets';
import { joinWithOr } from '../text-util';
import {
  BasicLandTypeSchema,
  CardKindSchema,
  ColorSchema,
  COLOR_WORDS,
  KeywordSchema,
  SupertypeSchema,
} from '../vocabulary';
import { defineEffectKind } from './family';

/**
 * One disjunctive permanent branch for `removeDisjunctivePermanent`
 * (e.g., Broken Wings, Make Your Move, Stream of Acid, Feast of Dreams, Piety Charm).
 */
export const DisjunctivePermanentBranchSchema = z.strictObject({
  cardType: CardKindSchema.optional(),
  allCardTypes: z.array(CardKindSchema).min(2).optional(),
  subtype: z.string().min(1).max(40).optional(),
  excludeColors: z.array(ColorSchema).min(1).optional(),
  excludeSupertypes: z.array(SupertypeSchema).min(1).optional(),
  withKeyword: KeywordSchema.optional(),
  minPower: z.int().min(1).max(20).optional(),
  tapped: z.literal(true).optional(),
  enchanted: z.literal(true).optional(),
  attachedToCardType: z.enum(['creature', 'land']).optional(),
  attachedToController: z.literal('you').optional(),
  multicolored: z.literal(true).optional(),
  landwalkType: BasicLandTypeSchema.optional(),
  hasDisturb: z.literal(true).optional(),
  activatedThisTurn: z.literal(true).optional(),
});
export type DisjunctivePermanentBranch = z.infer<typeof DisjunctivePermanentBranchSchema>;

const TokenSpecSchema = z.strictObject({
  power: z.int().min(0).max(20),
  toughness: z.int().min(1).max(20),
  colors: z.array(ColorSchema),
  subtypes: z.array(z.string().min(1).max(40)).min(1),
  keywords: z.array(KeywordSchema).optional(),
});

function renderDisjunctiveBranch(branch: DisjunctivePermanentBranch): string {
  const parts: string[] = [];
  if (branch.tapped === true) parts.push('tapped');
  if (branch.enchanted === true) parts.push('enchanted');
  if (branch.multicolored === true) parts.push('multicolored');
  if (branch.excludeSupertypes !== undefined) {
    parts.push(...branch.excludeSupertypes.map((s) => `non${s}`));
  }
  if (branch.excludeColors !== undefined) {
    parts.push(...branch.excludeColors.map((c) => `non${COLOR_WORDS[c]}`));
  }
  if (branch.allCardTypes !== undefined) {
    parts.push(branch.allCardTypes.join(' '));
  } else if (branch.subtype !== undefined) {
    parts.push(branch.subtype);
  } else if (branch.cardType !== undefined) {
    parts.push(branch.cardType);
  } else {
    parts.push('permanent');
  }
  let phrase = parts.join(' ');
  if (branch.withKeyword !== undefined) phrase += ` with ${branch.withKeyword}`;
  if (branch.minPower !== undefined) phrase += ` with power ${String(branch.minPower)} or greater`;
  if (branch.landwalkType !== undefined) phrase += ` with ${branch.landwalkType.toLowerCase()}walk`;
  if (branch.hasDisturb === true) phrase += ' with disturb';
  if (branch.activatedThisTurn === true) phrase += ' that was activated this turn';
  if (branch.attachedToCardType !== undefined) {
    phrase += ` attached to a ${branch.attachedToCardType}${branch.attachedToController === 'you' ? ' you control' : ''}`;
  }
  return phrase;
}

export const pareto24bRemovalCounterFamily = [
  defineEffectKind({
    /**
     * Destroy or exile a target permanent matching any of one or more disjunctive permanent predicates
     * (e.g., Broken Wings, Make Your Move, Exorcise, Stream of Acid, Befoul, Feast of Dreams,
     * Piety Charm, Devout Harpist, Savaen Elves, Miracle Worker, Venomous Vines, Ray of Ruin, Cut Short).
     */
    schema: z.strictObject({
      kind: z.literal('removeDisjunctivePermanent'),
      action: z.enum(['destroy', 'exile']),
      noRegenerate: z.literal(true).optional(),
      target: TargetSpecSchema,
      alternatives: z.array(DisjunctivePermanentBranchSchema).min(1).max(5),
      proliferateIfManaValueAtMost: z.int().min(0).max(20).optional(),
    }),
    render: (effect) => {
      const verb = effect.action === 'destroy' ? 'Destroy' : 'Exile';
      const body = `${verb} target ${joinWithOr(effect.alternatives.map(renderDisjunctiveBranch))}.`;
      const noRegen = effect.noRegenerate === true ? " It can't be regenerated." : '';
      const prolif =
        effect.proliferateIfManaValueAtMost !== undefined
          ? ` If that permanent's mana value was ${String(effect.proliferateIfManaValueAtMost)} or less, proliferate.`
          : '';
      return `${body}${noRegen}${prolif}`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPermanent', 'targetPermanentOpponentControls'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /**
     * Destroy or exile a target permanent (or graveyard card) along with all other matching objects
     * sharing its name (Wake of Destruction, Echoing Calm, Echoing Ruin, Deputy of Detention,
     * Banishment, Declaration in Stone, Legions to Ashes, Legion's End, Moratorium Stone).
     */
    schema: z.strictObject({
      kind: z.literal('removeTargetAndSameName'),
      action: z.enum(['destroy', 'exile']),
      target: TargetSpecSchema,
      sameNameScope: z.enum([
        'allPermanents',
        'targetControllerPermanents',
        'opponentsPermanents',
        'allGraveyardsAndBattlefield',
      ]),
      matchFilter: TargetFilterSchema.optional(),
      tokensOnly: z.literal(true).optional(),
      untilSourceLeaves: z.literal(true).optional(),
      investigatePerNontoken: z.literal(true).optional(),
      exileHandAndGraveyardCopies: z.literal(true).optional(),
    }),
    render: (effect) => {
      const verb = effect.action === 'destroy' ? 'Destroy' : 'Exile';
      const until = effect.untilSourceLeaves === true ? ' until this permanent leaves the battlefield' : '';
      const inv =
        effect.investigatePerNontoken === true
          ? ' That player investigates for each nontoken creature exiled this way.'
          : '';
      const handGy =
        effect.exileHandAndGraveyardCopies === true
          ? ' Then that player reveals their hand and exiles all cards with that name from their hand and graveyard.'
          : '';
      return `${verb} target permanent and all other matching permanents with the same name${until}.${inv}${handGy}`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [
        'targetPermanent',
        'targetPermanentOpponentControls',
        'targetCreature',
        'targetCreatureOpponentControls',
        'targetCardInAGraveyard',
      ],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /**
     * Destroy or exile a target permanent with a controller/referent follow-up
     * (Feed the Swarm, Assassin's Trophy, Price of Freedom, Roiling Terrain, Helldozer,
     * Viashino Heretic, Goblin Tinkerer, Kaervek's Purge, Avenger en-Dal, Infernal Reckoning,
     * Rashida Scalebane, Divine Gambit, Driftgloom Coyote, Wild Magic Surge, Soul Nova,
     * Silent Assassin, Suspend).
     */
    schema: z.strictObject({
      kind: z.literal('removeTargetWithFollowup'),
      action: z.enum(['destroy', 'exile']),
      noRegenerate: z.literal(true).optional(),
      untilSourceLeaves: z.literal(true).optional(),
      target: TargetSpecSchema,
      followup: z.discriminatedUnion('kind', [
        z.strictObject({ kind: z.literal('controllerLosesLifeEqualToManaValue') }),
        z.strictObject({
          kind: z.literal('targetControllerBasicLandFetch'),
          tapped: z.literal(true).optional(),
          toHand: z.literal(true).optional(),
          stunCounter: z.literal(true).optional(),
        }),
        z.strictObject({
          kind: z.literal('damageTargetControllerPerGraveyardCardType'),
          cardType: CardKindSchema,
        }),
        z.strictObject({ kind: z.literal('untapSourceIfNonbasicLand') }),
        z.strictObject({ kind: z.literal('damageTargetControllerEqualToManaValue') }),
        z.strictObject({ kind: z.literal('damageSourceEqualToManaValue') }),
        z.strictObject({ kind: z.literal('damageTargetControllerEqualToPowerIfDies') }),
        z.strictObject({
          kind: z.literal('gainLifeEqualToStat'),
          stat: z.enum(['power', 'toughness']),
          recipient: z.enum(['you', 'targetController']),
        }),
        z.strictObject({ kind: z.literal('targetControllerMayPutPermanentFromHand') }),
        z.strictObject({
          kind: z.literal('putPlusOneCounterOnSourceIfPowerAtMost'),
          maxPower: z.int().min(0).max(20),
        }),
        z.strictObject({ kind: z.literal('revealUntilSharesCardTypeToBattlefield') }),
        z.strictObject({ kind: z.literal('exileAttachedEquipment') }),
        z.strictObject({ kind: z.literal('delayedDestroyAtEndOfCombat') }),
        z.strictObject({
          kind: z.literal('exileWithTimeCountersAndSuspend'),
          count: z.int().min(1).max(10),
        }),
      ]),
    }),
    render: (effect, ctx) => {
      const verb = effect.action === 'destroy' ? 'Destroy' : 'Exile';
      const noRegen = effect.noRegenerate === true ? " It can't be regenerated." : '';
      if (effect.followup.kind === 'gainLifeEqualToStat' && effect.followup.recipient === 'you') {
        return `${verb} ${ctx.who(effect.target)}.${noRegen} You gain life equal to its ${effect.followup.stat}.`;
      }
      return `${verb} target permanent.${noRegen}`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [
        'targetPermanent',
        'targetPermanentOpponentControls',
        'targetCreature',
        'targetCreatureOpponentControls',
        'targetArtifactOrEnchantment',
      ],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /**
     * Conditional permanent removal where the condition is checked on resolution
     * (Hydroblast/Pyroblast permanent mode, Soul Rend, Overload, Drown in the Loch,
     * Rending Vines, Ghastly Demise, Lay Down Arms, Unified Strike, Blazing Hope,
     * Winnow, Wretched Banquet, Mythos of Nethroi, Cradle to Grave).
     */
    schema: z.strictObject({
      kind: z.literal('conditionalRemovePermanent'),
      action: z.enum(['destroy', 'exile']),
      noRegenerate: z.literal(true).optional(),
      target: TargetSpecSchema,
      condition: z.discriminatedUnion('kind', [
        z.strictObject({ kind: z.literal('hasColor'), color: ColorSchema }),
        z.strictObject({
          kind: z.literal('manaValueAtMost'),
          max: z.int().min(0).max(20),
          kickedMax: z.int().min(0).max(20).optional(),
        }),
        z.strictObject({ kind: z.literal('manaValueAtMostControllerGraveyard') }),
        z.strictObject({ kind: z.literal('manaValueAtMostYourHandSize') }),
        z.strictObject({ kind: z.literal('toughnessAtMostYourGraveyard') }),
        z.strictObject({ kind: z.literal('manaValueAtMostControlledSubtype'), subtype: BasicLandTypeSchema }),
        z.strictObject({
          kind: z.literal('powerAtMostBattlefieldSubtype'),
          subtype: z.string().min(1).max(40),
        }),
        z.strictObject({ kind: z.literal('powerAtLeastYourLife') }),
        z.strictObject({ kind: z.literal('anotherPermanentSharesName') }),
        z.strictObject({ kind: z.literal('leastPowerOnBattlefield') }),
        z.strictObject({
          kind: z.literal('isCreatureOrSpentColors'),
          colors: z.array(ColorSchema).min(1).max(5),
        }),
        z.strictObject({ kind: z.literal('enteredThisTurn') }),
      ]),
      targetControllerGainsLife: z.int().min(1).max(20).optional(),
    }),
    render: (effect) => {
      const verb = effect.action === 'destroy' ? 'Destroy' : 'Exile';
      const life =
        effect.targetControllerGainsLife !== undefined
          ? ` Its controller gains ${String(effect.targetControllerGainsLife)} life.`
          : '';
      return `${verb} target permanent if the condition holds.${life}`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [
        'targetPermanent',
        'targetPermanentOpponentControls',
        'targetCreature',
        'targetCreatureOpponentControls',
        'targetArtifactOrEnchantment',
      ],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /**
     * Destroy target permanent unless its controller takes damage or pays life equal to its toughness
     * (Lava Blister, Dwarven Driller, Essence Vortex).
     */
    schema: z.strictObject({
      kind: z.literal('destroyPermanentUnlessPenalty'),
      target: TargetSpecSchema,
      penalty: z.discriminatedUnion('kind', [
        z.strictObject({ kind: z.literal('damage'), amount: z.int().min(1).max(20) }),
        z.strictObject({ kind: z.literal('payLifeEqualToToughness') }),
      ]),
      noRegenerate: z.literal(true).optional(),
    }),
    render: (effect) =>
      effect.penalty.kind === 'damage'
        ? `Destroy target permanent unless its controller has this source deal ${String(effect.penalty.amount)} damage to them.`
        : 'Destroy target creature unless its controller pays life equal to its toughness.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPermanent', 'targetCreature'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /**
     * Generalized ability/legendary-spell counter with source filter and optional source destruction
     * (Bind, Squelch, Bind // Liberate, Rust, Ouphe Vandals, Tale's End, Interdict,
     * Emerald Dragon // Dissonant Wave, Deny the Witch, Teferi's Response, Voidmage Husher, Green Slime).
     */
    schema: z.strictObject({
      kind: z.literal('counterAbilityFiltered'),
      abilityKinds: z
        .array(z.enum(['activated', 'triggered']))
        .min(1)
        .max(2),
      alsoSpell: z.enum(['any', 'legendary']).optional(),
      sourceFilter: TargetFilterSchema.optional(),
      opponentsOnly: z.literal(true).optional(),
      targetSubject: z.enum(['landYouControl']).optional(),
      destroySourcePermanent: z.literal(true).optional(),
      cantActivateSourceThisTurn: z.literal(true).optional(),
      controllerLosesLifePerCreatureYouControl: z.literal(true).optional(),
      printedReminder: z.literal(true).optional(),
    }),
    render: (effect) => {
      const kinds = effect.abilityKinds.map((k) => `${k} ability`);
      if (effect.alsoSpell === 'legendary') kinds.push('legendary spell');
      if (effect.alsoSpell === 'any') kinds.unshift('spell');
      return `Counter target ${joinWithOr(kinds)}.`;
    },
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /**
     * Counter target spell unless its controller pays a dynamic generic mana toll
     * (Thassa's Rebuff, Mausoleum Wanderer, Rethink, Oppressive Will, Override,
     * Ixidor's Will, Spell Syphon, Spell Stutter, Rune Snag, Concerted Defense).
     */
    schema: z.strictObject({
      kind: z.literal('counterSpellUnlessDynamicToll'),
      spellFilter: SpellFilterSchema.optional(),
      baseGeneric: z.int().min(0).max(10),
      perUnitGeneric: z.int().min(1).max(10),
      tollSource: z.discriminatedUnion('kind', [
        z.strictObject({ kind: z.literal('devotion'), color: ColorSchema }),
        z.strictObject({ kind: z.literal('creaturePower') }),
        z.strictObject({ kind: z.literal('targetSpellManaValue') }),
        z.strictObject({ kind: z.literal('yourHandSize') }),
        z.strictObject({
          kind: z.literal('matchingPermanents'),
          whose: z.enum(['you', 'any']),
          filter: TargetFilterSchema,
        }),
        z.strictObject({ kind: z.literal('namedCardsInAllGraveyards'), name: z.string().min(1).max(80) }),
        z.strictObject({ kind: z.literal('yourPartySize') }),
      ]),
    }),
    render: (effect) =>
      `Counter target spell unless its controller pays {${String(effect.baseGeneric)}} plus {${String(effect.perUnitGeneric)}} per unit.`,
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /**
     * Conditional counterspell checked on resolution or with a spell-controller token payoff
     * (Hydroblast, Pyroblast, Prohibit, Drown in the Loch, Dispersal Shield,
     * Jaded Response, Strix Serenade).
     */
    schema: z.strictObject({
      kind: z.literal('conditionalCounterSpell'),
      spellFilter: SpellFilterSchema.optional(),
      condition: z
        .discriminatedUnion('kind', [
          z.strictObject({ kind: z.literal('hasColor'), color: ColorSchema }),
          z.strictObject({
            kind: z.literal('manaValueAtMost'),
            max: z.int().min(0).max(20),
            kickedMax: z.int().min(0).max(20).optional(),
          }),
          z.strictObject({ kind: z.literal('manaValueAtMostControllerGraveyard') }),
          z.strictObject({ kind: z.literal('manaValueAtMostGreatestControlledManaValue') }),
          z.strictObject({ kind: z.literal('sharesColorWithControlledCreature') }),
        ])
        .optional(),
      controllerCreatesToken: TokenSpecSchema.optional(),
    }),
    render: (effect) =>
      effect.controllerCreatesToken !== undefined
        ? 'Counter target spell. Its controller creates a creature token.'
        : 'Counter target spell if the condition holds.',
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /**
     * Counter target spell unless its controller accepts a non-mana penalty
     * (Molten Influence, Grip of Amnesia, Perplex).
     */
    schema: z.strictObject({
      kind: z.literal('counterSpellUnlessPenalty'),
      spellFilter: SpellFilterSchema.optional(),
      penalty: z.discriminatedUnion('kind', [
        z.strictObject({ kind: z.literal('damage'), amount: z.int().min(1).max(20) }),
        z.strictObject({ kind: z.literal('exileGraveyard') }),
        z.strictObject({ kind: z.literal('discardHand') }),
      ]),
    }),
    render: (effect) => {
      if (effect.penalty.kind === 'damage') {
        return `Counter target spell unless its controller has this spell deal ${String(effect.penalty.amount)} damage to them.`;
      }
      return effect.penalty.kind === 'exileGraveyard'
        ? 'Counter target spell unless its controller exiles all cards from their graveyard.'
        : 'Counter target spell unless its controller discards their hand.';
    },
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /**
     * Exile target graveyard card (or opponent's graveyard) with a follow-up payoff
     * (Release to Memory, Scour the Desert, Morbid Bloom, Ritual of the Returned,
     * Secret Salvage, Deathrite Shaman, Dire Fleet Daredevil, Rooting Moloch,
     * Practiced Scrollsmith, Lion Sash, Sequence Engine).
     */
    schema: z.strictObject({
      kind: z.literal('exileGraveyardWithFollowup'),
      target: TargetSpecSchema,
      wholeGraveyard: z.literal(true).optional(),
      followup: z.discriminatedUnion('kind', [
        z.strictObject({ kind: z.literal('createTokensPerExiledCreature'), token: TokenSpecSchema }),
        z.strictObject({ kind: z.literal('createTokensEqualToToughness'), token: TokenSpecSchema }),
        z.strictObject({
          kind: z.literal('createTokenWithExiledStats'),
          colors: z.array(ColorSchema),
          subtypes: z.array(z.string().min(1).max(40)).min(1),
        }),
        z.strictObject({ kind: z.literal('searchLibraryAnySameNameToHand') }),
        z.strictObject({ kind: z.literal('addManaAnyColor') }),
        z.strictObject({ kind: z.literal('putPlusOneCounterOnSourceIfPermanent') }),
        z.strictObject({
          kind: z.literal('mayCastExiled'),
          anyMana: z.literal(true).optional(),
          untilNextEndStep: z.literal(true).optional(),
          exileInsteadOfGraveyard: z.literal(true).optional(),
          playLandToo: z.literal(true).optional(),
        }),
      ]),
    }),
    render: (effect, ctx) => {
      const targetText =
        effect.wholeGraveyard === true ? "target opponent's graveyard" : ctx.who(effect.target);
      const exileClause = `Exile ${targetText}.`;
      const formatToken = (token: z.infer<typeof TokenSpecSchema>): string => {
        const colors =
          token.colors.length === 0 ? 'colorless' : token.colors.map((c) => COLOR_WORDS[c]).join(' and ');
        const kw =
          token.keywords !== undefined && token.keywords.length > 0
            ? ` with ${token.keywords.join(', ')}`
            : '';
        return `${String(token.power)}/${String(token.toughness)} ${colors} ${token.subtypes.join(' ')} creature token${kw}`;
      };
      const f = effect.followup;
      switch (f.kind) {
        case 'createTokensPerExiledCreature':
          return `${exileClause} Create a ${formatToken(f.token)} for each creature card exiled this way.`;
        case 'createTokensEqualToToughness':
          return `${exileClause} Create X ${formatToken(f.token)}s, where X is that card's toughness.`;
        case 'createTokenWithExiledStats': {
          const colors =
            f.colors.length === 0 ? 'colorless' : f.colors.map((c) => COLOR_WORDS[c]).join(' and ');
          const article = /^[aeiou]/iu.test(colors) ? 'an' : 'a';
          return `${exileClause} Create ${article} ${colors} ${f.subtypes.join(' ')} creature token. Its power is equal to that card's power and its toughness is equal to that card's toughness.`;
        }
        case 'searchLibraryAnySameNameToHand':
          return `${exileClause} Search your library for any number of cards with the same name as that card, reveal them, put them into your hand, then shuffle.`;
        case 'addManaAnyColor':
          return `${exileClause} Add one mana of any color.`;
        case 'putPlusOneCounterOnSourceIfPermanent':
          return `${exileClause} If it was a permanent card, put a +1/+1 counter on this permanent.`;
        case 'mayCastExiled': {
          const verb = f.playLandToo === true ? 'play' : 'cast';
          const window = f.untilNextEndStep === true ? 'until the end of your next turn' : 'this turn';
          const anyMana = f.anyMana === true ? ', and mana of any type can be spent to cast that spell' : '';
          const exileInstead =
            f.exileInsteadOfGraveyard === true
              ? ' If that spell would be put into a graveyard this turn, exile it instead.'
              : '';
          return `${exileClause} You may ${verb} that card ${window}${anyMana}.${exileInstead}`;
        }
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [
        'targetCardInYourGraveyard',
        'targetCardInAGraveyard',
        'targetCardInOpponentsGraveyard',
        'targetOpponent',
      ],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
