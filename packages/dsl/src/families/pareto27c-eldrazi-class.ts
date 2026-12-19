/**
 * Pareto 27C general CR-faithful effect family for:
 * - CR 716 Enchantment — Class level-up resolution (`advanceClassLevel`) and Class-specific effects
 * - Colorless mana `{C}` Eldrazi card effects (Kozilek the Great Distortion, Calamity of the Titans,
 *   Flayer of Loyalties, Matter Reshaper, Deceiver of Form, Inversion Behemoth, Selective Obliteration,
 *   Thief of Existence, Eldritch Immunity, Eldrazi Linebreaker, Eldrazi Confluence, Devourer of Destiny)
 * - Legendary Enchantment — Background commander-granted effects (Sword Coast Sailor, Guild Artisan,
 *   Agent of the Shadow Thieves, Veteran Soldier, Hardy Outlander, Noble Heritage, Popular Entertainer,
 *   Haunted One, Passionate Archaeologist, Tavern Brawler, Shameless Charlatan)
 * - Remaining `library.search` effects not covered by core `searchLibrary` or `pareto24a`:
 *   Doomsday, Auratouched Mage, Scion of the Ur-Dragon, Beseech the Mirror, opponent-split tutors
 *   (Ecological Appreciation, Emergent Ultimatum, Threats Undetected, Elemental Teachings,
 *   Turtles Forever, The Karst Enchanted), Pod/Evolution sacrificed-MV tutors (Repurposing Bay,
 *   Pyre of Heroes, Eldritch Evolution, Neoform), and conditional/multi-branch library tutors.
 */
import { z } from 'zod';
import { CardFilterSchema } from '../card-filter';
import { TargetSpecSchema } from '../targets';
import { numberWord } from '../text-util';
import {
  CardKindSchema,
  ColorSchema,
  GRANTABLE_KEYWORD_PRINT_NAMES,
  GrantableKeywordSchema,
} from '../vocabulary';
import { defineEffectKind } from './family';

const noParams = () => [];

export const pareto27cEldraziClassFamily = [
  // ---- CR 716 Enchantment Class level advancement ----
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('advanceClassLevel'),
      toLevel: z.union([z.literal(2), z.literal(3)]),
    }),
    render: (effect) => `Level ${String(effect.toLevel)}`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // ---- Colorless {C} Eldrazi effects ----
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('drawToHandSize'),
      targetSize: z.int().min(1).max(20),
    }),
    render: (effect) =>
      `if you have fewer than ${numberWord(effect.targetSize)} cards in hand, draw cards equal to the difference.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('exilePermanentsBelowRevealedManaValue'),
      cardTypes: z
        .array(z.enum(['creature', 'planeswalker']))
        .min(1)
        .max(2),
    }),
    render: (effect) => {
      const noun = effect.cardTypes.join(' and ');
      return `Exile each ${noun} with mana value less than the revealed card's mana value.`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('gainControlUntapSetBasePtAndKeywords'),
      target: TargetSpecSchema,
      basePower: z.int().min(0).max(20),
      baseToughness: z.int().min(0).max(20),
      keywords: z.array(GrantableKeywordSchema).min(1).max(4),
      annihilator: z.int().min(1).max(6).optional(),
    }),
    render: (effect) => {
      const kws = effect.keywords.map((kw) => GRANTABLE_KEYWORD_PRINT_NAMES[kw]);
      const parts =
        effect.annihilator !== undefined
          ? [...kws.slice(0, 1), `annihilator ${String(effect.annihilator)}`, ...kws.slice(1)]
          : kws;
      const joined =
        parts.length <= 2
          ? parts.join(' and ')
          : `${parts.slice(0, -1).join(', ')}, and ${parts.at(-1) ?? ''}`;
      return `gain control of target creature until end of turn. Untap that creature. Until end of turn, it has base power and toughness ${String(effect.basePower)}/${String(effect.baseToughness)} and gains ${joined}.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('revealTopPutPermanentIfMaxMvElseHand'),
      maxManaValue: z.int().min(0).max(20),
    }),
    render: (effect) =>
      `reveal the top card of your library. You may put that card onto the battlefield if it's a permanent card with mana value ${String(effect.maxManaValue)} or less. Otherwise, put that card into your hand.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('revealTopCopyCreaturesIfCreature'),
    }),
    render: () =>
      'reveal the top card of your library. If a creature card is revealed this way, you may have creatures you control other than this creature become copies of that card until end of turn. You may put that card on the bottom of your library.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('switchPtAnyNumberOfTargetsUntilEot'),
      target: TargetSpecSchema,
    }),
    render: () =>
      'switch the power and toughness of each of any number of target creatures until end of turn.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: noParams,
    },
    listings: { anyNumberTarget: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('selectiveObliteration'),
    }),
    render: () =>
      "Each player chooses a color. Then exile each permanent unless it's colorless or it's only the color its controller chose.",
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('eldraziExileAndGainLtbDraw'),
      target: TargetSpecSchema,
      cardName: z.string().min(1).max(80),
      maxManaValue: z.int().min(1).max(20),
    }),
    render: (effect) =>
      `exile up to one target noncreature, nonland permanent an opponent controls with mana value ${String(effect.maxManaValue)} or less. If you do, ${effect.cardName} gains "When this creature leaves the battlefield, target opponent draws a card."`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPermanent', 'targetPermanentOpponentControls'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('eldraziGrantProtectionFromEachColor'),
      target: TargetSpecSchema,
      scope: z.literal('permanentsYouControl').optional(),
      scopeFilter: z.strictObject({ cardTypes: z.array(z.literal('creature')).min(1) }).optional(),
    }),
    render: () => 'Target creature you control gains protection from each color until end of turn.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature', 'targetCreatureYouControl', 'noTarget'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('eldraziLinebreakerCombatPump'),
      target: TargetSpecSchema,
      subtype: z.string().min(1).max(40),
    }),
    render: (effect) =>
      `target creature you control gains haste and gets +X/+0 until end of turn, where X is the number of ${effect.subtype} you control.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature', 'targetCreatureYouControl'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('eldraziConfluenceModes'),
    }),
    render: () =>
      'Choose three. You may choose the same mode more than once.\n• Target creature gets +3/-3 until end of turn.\n• Exile target nonland permanent, then return it to the battlefield tapped under its owner\'s control.\n• Create a 1/1 colorless Eldrazi Scion creature token with "Sacrifice this token: Add {C}."',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // ---- Class & Background specialized effects ----
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('animateTargetLandWithLandCountPt'),
      target: TargetSpecSchema,
    }),
    render: () =>
      'target land you control becomes a creature with haste and "This creature\'s power and toughness are each equal to the number of lands you control." It\'s still a land.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPermanent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('putCountersAndAnimateArtifact'),
      target: TargetSpecSchema,
      counters: z.int().min(1).max(10),
      subtype: z.string().min(1).max(40),
    }),
    render: (effect) =>
      `put ${numberWord(effect.counters)} +1/+1 counters on target artifact you control. If it isn't a creature, it becomes a 0/0 ${effect.subtype} creature in addition to its other types.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPermanent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('eachOpponentDiscardsTwoUnlessNonland'),
    }),
    render: () => 'each opponent discards two cards unless they discard a nonland card.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('drawPerLowHandOpponent'),
      maxHandSize: z.int().min(0).max(5),
    }),
    render: (effect) =>
      `draw an additional card for each opponent who has ${numberWord(effect.maxHandSize)} or fewer cards in hand.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('reanimateAndGainToughnessLife'),
      target: TargetSpecSchema,
    }),
    render: () =>
      "return target creature card from your graveyard to the battlefield. You gain life equal to that creature's toughness.",
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCardInYourGraveyard'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('attackingCreaturePumpPerOtherAttackerAndDoubleStrike'),
      target: TargetSpecSchema,
    }),
    render: () =>
      'until end of turn, target attacking creature gets +1/+1 for each other attacking creature and gains double strike.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('revealTopUntilCardTypeToHand'),
      cardType: CardKindSchema,
    }),
    render: (effect) =>
      `reveal cards from the top of your library until you reveal an ${effect.cardType} card. Put that card into your hand and the rest on the bottom of your library in a random order.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'libraryDig' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('sacrificeOthersReanimateWithFinality'),
      count: z.int().min(1).max(6),
    }),
    render: (effect) =>
      `you may sacrifice ${numberWord(effect.count)} other nonland permanents. If you do, return a creature card from your graveyard to the battlefield with a finality counter on it.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('revealTopLandCreateTokenThenDraw'),
      tokenPower: z.int().min(0).max(10),
      tokenToughness: z.int().min(1).max(10),
      tokenColor: ColorSchema,
      tokenSubtype: z.string().min(1).max(40),
    }),
    render: (effect) => {
      const colorWord = { W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green' }[effect.tokenColor];
      return `look at the top card of your library. You may reveal it if it's a land card. Create a ${String(effect.tokenPower)}/${String(effect.tokenToughness)} ${colorWord} ${effect.tokenSubtype} creature token if you revealed it this way. Then draw a card.`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('millAndExileGraveyardRandomPlayable'),
    }),
    render: () =>
      'mill a card, then exile a card from your graveyard at random. You may play the exiled card this turn.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('exileTopImpulsePlayThisTurn'),
      count: z.int().min(1).max(4),
      pumpPowerByMv: z.literal(true).optional(),
    }),
    render: (effect) => {
      if (effect.pumpPowerByMv === true) {
        return "exile the top card of your library. This creature gets +X/+0 until end of turn, where X is that card's mana value. You may play that card this turn.";
      }
      const noun = effect.count === 1 ? 'the top card' : `the top ${numberWord(effect.count)} cards`;
      const pron = effect.count === 1 ? 'it' : 'them';
      return `exile ${noun} of your library. You may play ${pron} this turn.`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('classSorcererSpellDamage'),
    }),
    render: () =>
      "that spell deals damage to each opponent equal to the number of instant and sorcery spells you've cast this turn.",
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('backgroundAttackHighestLifeEffect'),
      mode: z.enum([
        'unblockable',
        'twoTreasures',
        'counterDeathtouchIndestructible',
        'soldiersPerOpponent',
        'pumpOtherByPower',
      ]),
      target: TargetSpecSchema.optional(),
    }),
    render: (effect) => {
      switch (effect.mode) {
        case 'unblockable':
          return "if no opponent has more life than that player, this creature can't be blocked this turn.";
        case 'twoTreasures':
          return 'if no opponent has more life than that player, you create two Treasure tokens.';
        case 'counterDeathtouchIndestructible':
          return 'if no opponent has more life than that player, put a +1/+1 counter on this creature. It gains deathtouch and indestructible until end of turn.';
        case 'soldiersPerOpponent':
          return "if no opponent has more life than that player, for each opponent, create a 1/1 white Soldier creature token that's tapped and attacking that opponent.";
        case 'pumpOtherByPower':
          return "if no opponent has more life than that player, another target creature you control gets +X/+X until end of turn, where X is this creature's power.";
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('backgroundHauntedOneBoost'),
    }),
    render: () =>
      'it and other creatures you control that share a creature type with it each get +2/+0 and gain undying until end of turn.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('goadTargetCreature'),
      target: TargetSpecSchema,
    }),
    render: () => 'goad target creature that player controls.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  // ---- Remaining Library Search effects ----
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('doomsdaySearch'),
      count: z.int().min(1).max(10),
    }),
    render: (effect) =>
      `Search your library and graveyard for ${numberWord(effect.count)} cards and exile the rest. Put the chosen cards on top of your library in any order. You lose half your life, rounded up.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'libraryDig' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('searchLibraryAttachAura'),
    }),
    render: () =>
      "search your library for an Aura card that could enchant it. If this creature is on the battlefield, put that card onto the battlefield attached to it. If you don't, reveal the Aura card and put it into your hand. Then shuffle.",
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'libraryDig' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('searchLibraryGraveyardAndCopy'),
      subtype: z.string().min(1).max(40),
      cardName: z.string().min(1).max(80),
    }),
    render: (effect) =>
      `Search your library for a ${effect.subtype} permanent card and put it into your graveyard. If you do, ${effect.cardName} becomes a copy of that card until end of turn. Then shuffle.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'libraryDig' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('searchLibraryExileFaceDownCastOrHand'),
      maxFreeManaValue: z.int().min(0).max(20),
      requireBargain: z.literal(true).optional(),
    }),
    render: (effect) =>
      `Search your library for a card, exile it face down, then shuffle. If this spell was bargained, you may cast the exiled card without paying its mana cost if that spell's mana value is ${String(effect.maxFreeManaValue)} or less. Put the exiled card into your hand if it wasn't cast this way.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'libraryDig' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('searchLibraryOpponentSplit'),
      filter: CardFilterSchema,
      count: z.int().min(2).max(6),
      opponentChooseCount: z.int().min(1).max(4),
      zones: z.enum(['library', 'libraryAndGraveyard', 'libraryOrOutside']).optional(),
      constraint: z
        .enum(['differentNames', 'differentPowers', 'monocoloredDifferentNames', 'allDistinctAttributes'])
        .optional(),
      maxManaValueFromChosenX: z.literal(true).optional(),
      chosenTo: z.enum(['libraryShuffle', 'graveyard', 'hand']),
      restTo: z.enum(['battlefield', 'battlefieldTapped', 'hand', 'castFree', 'libraryShuffle']),
      exileSelf: z.literal(true).optional(),
      target: TargetSpecSchema.optional(),
      printedClause: z.string().min(1).max(500),
    }),
    render: (effect) => effect.printedClause,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetOpponent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'libraryDig' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('searchLibraryBySacrificedManaValue'),
      filter: CardFilterSchema,
      mvBonus: z.int().min(0).max(5),
      mvMode: z.enum(['exact', 'atMost']),
      shareCreatureType: z.literal(true).optional(),
      withPlusOneCounter: z.literal(true).optional(),
      exileSelf: z.literal(true).optional(),
      printedClause: z.string().min(1).max(400),
    }),
    render: (effect) => effect.printedClause,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'libraryDig' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('searchLibraryConditional'),
      filter: CardFilterSchema,
      altFilter: CardFilterSchema.optional(),
      count: z.int().min(1).max(10).optional(),
      altCount: z.int().min(1).max(10).optional(),
      mode: z.enum([
        'tithe',
        'ruinInTheirWake',
        'nissasTriumph',
        'fiveDoctors',
        'aangsJourney',
        'fromFatherToSon',
        'archdruidsCharm',
        'visionQuest',
        'dinasGuidance',
        'oriqLoremage',
        'zirilan',
        'myrIncubator',
        'wildResearch',
        'celebrateTheHarvest',
        'gaeasBalance',
        'insidiousDreams',
        'viewpointSynchronization',
        'ferventMastery',
        'verdantMastery',
        'digUp',
        'analyzeThePollen',
        'sisay',
        'instrumentOfTheBards',
        'rocco',
        'monumentToPerfection',
        'axgardArmory',
        'grimReminder',
        'kasmina',
        'picard',
        'pointTheWay',
        'celestialReunion',
      ]),
      target: TargetSpecSchema.optional(),
      printedClause: z.string().min(1).max(500),
    }),
    render: (effect) => effect.printedClause,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetOpponent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'libraryDig' },
  }),
] as const;
