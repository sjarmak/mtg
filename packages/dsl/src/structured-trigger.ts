import { z } from 'zod';
import { CardFilterSchema } from './card-filter';
import { CounterKindSchema } from './counters';
import { KeywordAbilityKindsSchema, SharedFilterSchema } from './targets';
import { CardKindSchema, ColorSchema, KeywordSchema, SUBTYPE_PATTERN } from './vocabulary';

/** The highest chapter any printed Saga reaches (Long List of the Ents, chapters I-VI, is the maximum today). */
export const MAX_SAGA_CHAPTER = 10;

const ControllerSchema = z.enum(['you', 'opponent']);
const SubjectSchema = z.strictObject({
  controller: ControllerSchema.optional(),
  other: z.literal(true).optional(),
  self: z.literal(true).optional(),
  /** CR 702.103: matches either this permanent (when unattached) or the creature it enchants (when bestowed). */
  orEnchanted: z.literal(true).optional(),
  nontoken: z.literal(true).optional(),
  token: z.literal(true).optional(),
  withCounter: CounterKindSchema.optional(),
  /** CR 122.1: matches a permanent with one or more counters of any kind on it. */
  anyCounter: z.literal(true).optional(),
  /** CR 508 / 603.2: restrict a `dies` trigger to attacking creatures (Kithkin Mourncaller). */
  attacking: z.literal(true).optional(),
  /** CR 508.2 / 603.2c: batch attack trigger ("Whenever one or more ... attack"). */
  oneOrMore: z.literal(true).optional(),
  damagedBySourceThisTurn: z.literal(true).optional(),
  /** Matches permanents/spells of the creature type chosen as the source permanent entered. */
  chosenCreatureType: z.literal(true).optional(),
  /** CR 700.9: matches a modified permanent (equipped, enchanted by controller's Aura, or has counters). */
  modified: z.literal(true).optional(),
  /** CR 903.3: matches a commander permanent. */
  commander: z.literal(true).optional(),
  orSubtypes: z.array(z.string()).min(1).optional(),
  filter: SharedFilterSchema.extend({
    keywordAbilities: KeywordAbilityKindsSchema.optional(),
    excludeSubtypes: z.array(z.string().min(1).max(40)).min(1).optional(),
  }),
});

export const DrawsTriggerSchema = z.strictObject({
  kind: z.literal('draws'),
  controller: ControllerSchema.optional(),
  /** CR 603.2: restrict to the Nth card that player draws each turn (e.g. second card each turn). */
  nthCardEachTurn: z.int().min(2).max(5).optional(),
  /** CR 603.2 / Orcish Bowmasters: exclude the first card that player draws in each of their draw steps. */
  exceptFirstInDrawStep: z.literal(true).optional(),
  /** CR 603.2 / Orcish Bowmasters: also triggers when this creature enters the battlefield. */
  orSelfEnters: z.literal(true).optional(),
});

/** CR 724.1: "Whenever you / an opponent / a player becomes the monarch, ..." */
export const BecomesMonarchTriggerSchema = z.strictObject({
  kind: z.literal('becomesMonarch'),
  controller: ControllerSchema.optional(),
});

/** CR 730.2c: "Whenever day becomes night or night becomes day, ..." */
export const DayNightTransitionTriggerSchema = z.strictObject({
  kind: z.literal('dayBecomesNightOrNightBecomesDay'),
});

/** CR 700.2: "Whenever you face a dilemma, ..." (as you choose one or more modes for a spell or ability). */
export const FacedDilemmaTriggerSchema = z.strictObject({
  kind: z.literal('facedDilemma'),
});

/** CR 603.2: "Whenever a creature you control of the chosen type enters or attacks, ..." (Kindred Discovery). */
export const ControlledChosenTypeEntersOrAttacksTriggerSchema = z.strictObject({
  kind: z.literal('controlledChosenTypeEntersOrAttacks'),
});

/** CR 701.52a: "Whenever the Ring tempts you, ..." */
export const RingTemptsYouTriggerSchema = z.strictObject({
  kind: z.literal('ringTemptsYou'),
  choseOtherThanSelf: z.literal(true).optional(),
  fromGraveyard: z.literal(true).optional(),
});

/** CR 701.52a: "Whenever you choose a creature as your Ring-bearer, ..." */
export const ChooseRingBearerTriggerSchema = z.strictObject({
  kind: z.literal('chooseRingBearer'),
});

/** CR 603.8: "When this permanent has no <counter> counters on it, ..." (Dark Depths). */
export const SelfHasNoCountersTriggerSchema = z.strictObject({
  kind: z.literal('selfHasNoCounters'),
  counter: CounterKindSchema,
});

/** CR 603.8 / Mazemind Tome: "When there are N or more <counter> counters on {name}, ..." */
export const SelfHasCountersAtLeastTriggerSchema = z.strictObject({
  kind: z.literal('selfHasCountersAtLeast'),
  counter: CounterKindSchema,
  count: z.int().min(1).max(20),
});

export const GainsLifeTriggerSchema = z.strictObject({
  kind: z.literal('gainsLife'),
  controller: ControllerSchema.optional(),
  firstTimeEachTurn: z.literal(true).optional(),
});

export const LosesLifeTriggerSchema = z.strictObject({
  kind: z.literal('losesLife'),
  controller: ControllerSchema.optional(),
});

export const ActivatesNonManaAbilityTriggerSchema = z.strictObject({
  kind: z.literal('activatesNonManaAbility'),
  controller: ControllerSchema.optional(),
  sourceCardTypes: z
    .array(z.enum(['artifact', 'creature']))
    .min(1)
    .max(2)
    .optional(),
  /** When true, fires for mana abilities too (Ceaseless Searblades). */
  includeMana: z.literal(true).optional(),
  /** Restrict to abilities activated from a permanent with this subtype. */
  sourceSubtype: z
    .string()
    .regex(/^[A-Za-z][A-Za-z0-9-]*$/u)
    .optional(),
  /** Printed phrasing: ", if it isn't a mana ability," (Kurkesh, Onakke Ancient). */
  printedIfClause: z.literal(true).optional(),
});

/** CR 701.8 / 702.29a: triggers whenever a player discards (including cycles) a card. */
export const DiscardsTriggerSchema = z.strictObject({
  kind: z.literal('discards'),
  controller: ControllerSchema.optional(),
  other: z.literal(true).optional(),
  oneOrMore: z.literal(true).optional(),
  printedCycleOrDiscard: z.literal(true).optional(),
  /** CR 603.2: restrict to a discarded card matching this card-type category (Waste Not, Mishra). */
  cardFilter: z.enum(['creature', 'land', 'artifact', 'noncreatureNonland']).optional(),
});

/** CR 509.1h: "Whenever this creature attacks and isn't blocked, ..." */
export const AttacksAndIsntBlockedTriggerSchema = z.strictObject({
  kind: z.literal('attacksAndIsntBlocked'),
});

/** CR 702.128 / 702.129: "Whenever you activate an eternalize or embalm ability, ..." */
export const ActivatesEmbalmOrEternalizeTriggerSchema = z.strictObject({
  kind: z.literal('activatesEmbalmOrEternalize'),
  controller: ControllerSchema.optional(),
});

/** CR 603.2: "Whenever a creature deals damage to you, ..." retaining the dealing creature. */
export const CreatureDealsDamageToYouTriggerSchema = z.strictObject({
  kind: z.literal('creatureDealsDamageToYou'),
});

/** CR 603.2: "Whenever you cast a spell with mana value equal to the number of <counter> counters on this permanent, ..." */
export const CastsSpellWithManaValueEqualToSourceCountersTriggerSchema = z.strictObject({
  kind: z.literal('castsSpellWithManaValueEqualToSourceCounters'),
  counter: CounterKindSchema,
});

export const CastsAnySpellTriggerSchema = z.strictObject({
  kind: z.literal('casts'),
  subject: z.strictObject({ controller: ControllerSchema.optional(), filter: z.strictObject({}) }),
});

export const StructuredTriggerSchema = z
  .discriminatedUnion('kind', [
    DrawsTriggerSchema,
    BecomesMonarchTriggerSchema,
    RingTemptsYouTriggerSchema,
    ChooseRingBearerTriggerSchema,
    SelfHasNoCountersTriggerSchema,
    SelfHasCountersAtLeastTriggerSchema,
    GainsLifeTriggerSchema,
    LosesLifeTriggerSchema,
    ActivatesNonManaAbilityTriggerSchema,
    DiscardsTriggerSchema,
    AttacksAndIsntBlockedTriggerSchema,
    ActivatesEmbalmOrEternalizeTriggerSchema,
    CreatureDealsDamageToYouTriggerSchema,
    CastsSpellWithManaValueEqualToSourceCountersTriggerSchema,
    z.strictObject({
      kind: z.enum([
        'enters',
        'dies',
        'leaves',
        'sacrifices',
        'casts',
        'attacks',
        'blocks',
        'attacksOrBlocks',
        'becomesBlocked',
        'taps',
        'untaps',
        'tapsForMana',
        'explores',
        'turnedFaceUp',
      ]),
      subject: SubjectSchema,
      /** CR 603.2: restrict a `casts` trigger to spells cast during an opponent's turn (Dreamspoiler Witches). */
      duringOpponentsTurn: z.literal(true).optional(),
      /** CR 601.2: matches only spells cast from their caster's hand (e.g. Knowledge Pool). */
      fromHand: z.literal(true).optional(),
      /** CR 506.5: restrict an `attacks` trigger to attacking alone (Grunn, the Lonely King). */
      alone: z.literal(true).optional(),
      /** CR 603.2: restrict a `casts` trigger to spells sharing the source permanent's chosen color. */
      chosenColor: z.literal(true).optional(),
      /** CR 603.2: restrict a `casts` trigger to spells cast during your turn (Eyes of the Wisent). */
      duringYourTurn: z.literal(true).optional(),
      /** CR 603.2: restrict a `casts` trigger to the Nth spell cast by that player each turn (Incursion Specialist). */
      nthSpellEachTurn: z.int().min(2).max(5).optional(),
      /** CR 603.2: restrict an `attacks` trigger to the first time this creature attacks each turn (Aurelia). */
      firstTimeEachTurn: z.literal(true).optional(),
      /** CR 708.8: "When this creature enters or is turned face up, ..." (Efreet Weaponmaster, Ponyback Brigade). */
      orSelfEnters: z.literal(true).optional(),
      /** CR 603.2 / 700.4: "Whenever <self> attacks or dies, ..." (Gorex, the Tombshell). */
      orSelfDies: z.literal(true).optional(),
      /** CR 603.10a / God-Eternal cycle: "When <self> dies or is put into exile from the battlefield, ..." */
      orExiledFromBattlefield: z.literal(true).optional(),
      /** CR 603.2: restrict a `casts` trigger to the player's Nth spell in a turn (Vance's Blasting Cannons). */
      nthSpellThisTurn: z.int().min(2).max(10).optional(),
      /** CR 707.10 / Magecraft: also fires whenever that player copies a matching spell. */
      orCopies: z.literal(true).optional(),
      /** CR 603.2: "Whenever you cast your first spell during each opponent's turn, ..." */
      firstDuringOpponentsTurn: z.literal(true).optional(),
      /** CR 105.2b: restrict a `casts` trigger to multicolored spells. */
      multicolored: z.literal(true).optional(),
      /** CR 205.3: "Whenever you cast a Spirit or Arcane spell, ..." */
      spiritOrArcane: z.literal(true).optional(),
      /** CR 601.2: restrict a `casts` trigger to spells cast from that player's library (Melek). */
      fromLibrary: z.literal(true).optional(),
      /** CR 603.2: restrict a `casts` trigger to spells targeting this permanent (without Heroic ability word). */
      targetingSelf: z.literal(true).optional(),
      /** CR 603.2: restrict a `casts` trigger to spells targeting only this permanent (Reflective Golem). */
      targetingOnlySelf: z.literal(true).optional(),
      /** CR 603.2: "Whenever the first noncreature spell of a turn is cast, ..." (Nullstone Gargoyle). */
      firstNoncreatureOfTurn: z.literal(true).optional(),
      /** CR 603.2: restrict a `casts` trigger to spells cast with no mana spent (Boromir, Warden of the Tower). */
      noManaSpent: z.literal(true).optional(),
      /** CR 603.6a + 603.6c: "When this creature enters or leaves the battlefield, ..." (Bilbo, Retired Burglar). */
      orSelfLeaves: z.literal(true).optional(),
      /** CR 601.2: restrict a `casts` trigger to spells cast from anywhere other than hand (Vega, Mizzix). */
      fromOtherThanHand: z.literal(true).optional(),
      /** CR 601.2: restrict a `casts` trigger to spells cast from your graveyard. */
      fromGraveyard: z.literal(true).optional(),
      /** CR 601.2: restrict a `casts` trigger to spells cast from exile (Nalfeshnee). */
      fromExile: z.literal(true).optional(),
      /** CR 605.1b: restrict a `tapsForMana` trigger to basic lands (Gauntlet of Power). */
      basicOnly: z.literal(true).optional(),
      /** CR 605.1b: restrict a `tapsForMana` trigger to mana of the source's chosen color (Gauntlet of Power). */
      chosenColorMana: z.literal(true).optional(),
      /** CR 605.1b / Forsaken Monument: restrict a `tapsForMana` trigger to permanents tapped for {C}. */
      colorlessMana: z.literal(true).optional(),
      /** CR 605.1b / 607.2a: restrict a `tapsForMana` trigger to permanents sharing a name with a card exiled with this source. */
      sameNameAsLinkedExile: z.literal(true).optional(),
      /** CR 603.2: restrict a `casts` trigger to spells targeting a creature you control (Season of Growth). */
      targetingControlledCreature: z.literal(true).optional(),
      /** CR 715: restrict a `casts` trigger to creature spells that have an Adventure. */
      hasAdventure: z.literal(true).optional(),
      /** CR 702.85: restrict a `casts` trigger to spells with cascade. */
      hasCascade: z.literal(true).optional(),
      /** CR 107.3: restrict a `casts` trigger to spells with {X} in their mana cost. */
      hasXInManaCost: z.literal(true).optional(),
      /** CR 105.2c: restrict a `casts` trigger to colorless spells (Kozilek's Sentinel, Molten Nursery). */
      colorless: z.literal(true).optional(),
      /** CR 603.2: restrict a `casts` trigger to the first matching spell that player casts each turn. */
      firstOfTurn: z.literal(true).optional(),
      /** CR 105.2: restrict a `casts` trigger to spells that have at least one of these colors (Questing Druid). */
      multiColors: z.array(ColorSchema).min(2).max(5).optional(),
      /** CR 205.3: "an instant, sorcery, or <Subtype> spell" (Windrider Wizard, Umara Wizard). */
      instantSorceryOrSubtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      /** CR 205.3: "a noncreature or <Subtype> spell" (Firespitter Whelp). */
      noncreatureOrSubtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      /** CR 603.2: "Whenever you play a land or cast a spell" (The Endstone, Flubs). */
      orPlayLand: z.literal(true).optional(),
      /** CR 603.2: restrict a `casts` trigger to spells with mana value <= N (Scalding Viper). */
      maxManaValue: z.int().min(0).max(20).optional(),
      /** CR 603.2: restrict a `casts` trigger to creature spells with power >= N (Gwenna). */
      minCreaturePower: z.int().min(1).max(20).optional(),
      /** CR 508.3: restrict an `attacks` trigger by whom the creature attacks (Hissing Miasma, Gahiji). */
      attacksTarget: z.enum(['you', 'opponentOrPlaneswalker']).optional(),
      /** CR 603.6a: restrict an `enters` trigger to permanents that entered tapped (Amulet of Vigor). */
      entersTapped: z.literal(true).optional(),
      /** CR 701.28: "Whenever this creature enters or transforms into CARDNAME" (Ulrich, Brutal Cathar). */
      orSelfTransformsInto: z.literal(true).optional(),
    }),
    /** CR 603.2c: "Whenever [subject] becomes the target of a spell [or ability] [an opponent/you control], ..." */
    z.strictObject({
      kind: z.literal('becomesTarget'),
      subject: SubjectSchema,
      byOpponent: z.literal(true).optional(),
      fromSpellOnly: z.literal(true).optional(),
      orSelfAttacks: z.literal(true).optional(),
      byController: ControllerSchema.optional(),
      /** CR 603.2: restrict to the first time this permanent becomes targeted each turn (Glyph Keeper, Glasskite). */
      firstTimeEachTurn: z.literal(true).optional(),
      /** CR 603.2c: "Whenever you or a permanent you control becomes the target ..." (Unsettled Mariner, Rayne). */
      youOrPermanent: z.literal(true).optional(),
    }),
    z.strictObject({
      kind: z.literal('phase'),
      step: z.enum([
        'upkeep',
        'draw',
        'firstMain',
        'eachMain',
        'beginCombat',
        'endCombat',
        'postcombatMain',
        'end',
      ]),
      controller: ControllerSchema.optional(),
      /** CR 603.4 / 113.6m: triggers from exile when this card is exiled with this counter (Darigaaz Reincarnated). */
      ifExiledWithCounter: CounterKindSchema.optional(),
    }),
    z.strictObject({
      kind: z.literal('attackersDeclared'),
      controller: ControllerSchema.optional(),
      minAttackers: z.int().min(1).max(20).optional(),
      exactlyCount: z.int().min(2).max(10).optional(),
      keyword: KeywordSchema.optional(),
      subtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).min(1).max(3).optional(),
      legendaryOnly: z.literal(true).optional(),
      totalPowerAtLeast: z.int().min(1).max(30).optional(),
      attacksAPlayer: z.literal(true).optional(),
    }),
    /** CR 603.10: "Whenever a permanent owned/controlled by ... is put into a graveyard from the battlefield". */
    z.strictObject({
      kind: z.literal('permanentPutIntoGraveyard'),
      owner: z.enum(['you', 'opponent', 'anotherPlayer']).optional(),
      controller: ControllerSchema.optional(),
      orSubtypes: z.array(z.string()).min(1).optional(),
    }),
    /** CR 603.10: "Whenever a creature card leaves an opponent's graveyard" (may trigger from graveyard). */
    z.strictObject({
      kind: z.literal('cardLeavesGraveyard'),
      whose: ControllerSchema,
      filter: CardFilterSchema,
    }),
    z.strictObject({
      kind: z.literal('scry'),
      controller: ControllerSchema,
      mode: z.enum(['scry', 'surveil', 'scryOrSurveil']).optional(),
      firstTimeEachTurn: z.literal(true).optional(),
    }),
    z.strictObject({
      kind: z.literal('combatDamageToPlayer'),
      subject: SubjectSchema,
      recipient: z.enum(['opponent', 'you']).optional(),
      /** CR 510.3a: "deals combat damage to a player or planeswalker". */
      orPlaneswalker: z.literal(true).optional(),
      /** CR 510.3a: "deals combat damage to a player or battle". */
      orBattle: z.literal(true).optional(),
      /** CR 120.3: widens combat damage to any damage dealt to a player/opponent. */
      includesNoncombat: z.literal(true).optional(),
      /** CR 603.2: "Whenever <this> enters or deals combat damage to a player, ..." */
      orSelfEnters: z.literal(true).optional(),
      /** Presentation only: renders "one of your opponents" instead of "an opponent". */
      printedOneOfYourOpponents: z.literal(true).optional(),
    }),
    /** CR 509.1: "Whenever <this> blocks [or becomes blocked by] [one or more] <filter> creature(s), ..." */
    z.strictObject({
      kind: z.literal('selfBlocksOrBecomesBlockedBy'),
      mode: z.enum(['blocks', 'becomesBlockedBy', 'blocksOrBecomesBlockedBy']),
      oneOrMore: z.literal(true).optional(),
      filter: SharedFilterSchema.optional(),
    }),
    /** CR 510.3a: "Whenever a <subject> deals combat damage to a creature, ..." retaining the damaged creature. */
    z.strictObject({
      kind: z.literal('creatureDealsCombatDamageToCreature'),
      subject: SubjectSchema,
    }),
    z.strictObject({
      kind: z.literal('damageReceived'),
      subject: SubjectSchema.optional(),
      combatOnly: z.literal(true).optional(),
      /** CR 603.2c: "Whenever a source deals damage to this creature" fires once per source and retains its controller. */
      perSource: z.literal(true).optional(),
    }),
    /** CR 603.2: "Whenever this creature deals [combat] damage, ..." or "Whenever an instant or sorcery spell you control deals damage, ..." */
    z.strictObject({
      kind: z.literal('damageDealt'),
      combatOnly: z.literal(true).optional(),
      /** CR 603.2: "Whenever a creature you control deals combat damage, ..." (Five-Alarm Fire). */
      combatCreatureController: ControllerSchema.optional(),
      source: z
        .strictObject({
          controller: ControllerSchema.optional(),
          spellTypes: z
            .array(z.enum(['instant', 'sorcery']))
            .min(1)
            .max(2)
            .refine((types) => new Set(types).size === types.length, 'spellTypes must not repeat a type'),
        })
        .optional(),
    }),
    /** CR 702.55: "When [this creature enters or] the creature [it/this card] haunts dies, ..." */
    z.strictObject({
      kind: z.literal('hauntedCreatureDies'),
      orSelfEnters: z.literal(true).optional(),
    }),
    z.strictObject({
      kind: z.literal('countersPlaced'),
      placer: ControllerSchema.optional(),
      counter: CounterKindSchema.optional(),
      anyCounter: z.literal(true).optional(),
      subject: SubjectSchema,
      printedPassive: z.literal(true).optional(),
    }),
    /** CR 702.122d: "Whenever this creature crews a Vehicle, ..." retaining that Vehicle. */
    z.strictObject({
      kind: z.literal('crewsVehicle'),
    }),
    /** CR 303.4 / Curse: "At the beginning of enchanted player's upkeep, ..." retaining that player. */
    z.strictObject({
      kind: z.literal('enchantedPlayerUpkeep'),
    }),
    /** CR 303.4 / Curse: "Whenever a creature deals combat damage to enchanted player, ..." retaining that creature. */
    z.strictObject({
      kind: z.literal('combatDamageToEnchantedPlayer'),
    }),
    /** CR 303.4 / Aura: "Whenever enchanted creature deals damage to an opponent, ..." */
    z.strictObject({
      kind: z.literal('enchantedCreatureDealsDamageToOpponent'),
    }),
    /** CR 301.5 / Equipment: "Whenever equipped creature attacks, ..." */
    z.strictObject({
      kind: z.literal('equippedCreatureAttacks'),
    }),
    /** CR 301.5 / Equipment: "Whenever equipped creature blocks or becomes blocked by a <Subtype> / one or more creatures, ..." */
    z.strictObject({
      kind: z.literal('equippedCreatureBlocksOrBecomesBlockedBySubtype'),
      subtype: z
        .string()
        .regex(/^[A-Za-z][A-Za-z0-9-]*$/u)
        .optional(),
    }),
    /** CR 603.2: "Whenever a creature card is put into an opponent's graveyard from their library, ..." retaining that card. */
    z.strictObject({
      kind: z.literal('creatureCardPutIntoOpponentGraveyardFromLibrary'),
    }),
    /** CR 603.6c: "Whenever a creature card is put into an opponent's graveyard from anywhere, ..." (Lazav). */
    z.strictObject({
      kind: z.literal('creatureCardPutIntoOpponentGraveyardFromAnywhere'),
    }),
    /** CR 605.1b: "Whenever enchanted land is tapped for mana, ..." (Verdant Haven). */
    z.strictObject({
      kind: z.literal('enchantedLandTappedForMana'),
    }),
    /** CR 702.107: "Whenever you activate this creature's outlast ability, ..." (Herald of Anafenza). */
    z.strictObject({
      kind: z.literal('activatesSelfOutlast'),
    }),
    /** CR 603.2c: "Whenever one or more cards are put into exile from your graveyard, ..." (Rakshasa Vizier). */
    z.strictObject({
      kind: z.literal('cardsExiledFromGraveyard'),
      controller: ControllerSchema,
    }),
    /**
     * CR 714.2: a Saga's chapter ability, `I — ...` or the grouped `I, II — ...`.
     * It triggers when lore counters are put on the Saga and the number of
     * lore counters crosses one of `chapters` (CR 714.2c). Printed as roman
     * numerals, so the ascending list is the whole card-facing face of it.
     */
    z.strictObject({
      kind: z.literal('chapter'),
      chapters: z
        .array(z.int().min(1).max(MAX_SAGA_CHAPTER))
        .min(1)
        .max(MAX_SAGA_CHAPTER)
        .refine(
          (chapters) => chapters.every((chapter, index) => index === 0 || chapter > chapters[index - 1]!),
          'chapter numbers must be strictly ascending',
        ),
    }),
    /** CR 107.14: "Whenever you get one or more {E}, ..." */
    z.strictObject({
      kind: z.literal('getsEnergy'),
      controller: ControllerSchema.optional(),
      printedReminder: z.literal(true).optional(),
    }),
    /** CR 701.5: "Whenever a spell or ability you control counters a spell, ..." */
    z.strictObject({
      kind: z.literal('countersSpell'),
      controller: ControllerSchema.optional(),
    }),
    /** CR 119.3: "Whenever you lose life for the first time each turn, ..." */
    z.strictObject({
      kind: z.literal('losesLifeFirstTimeEachTurn'),
      controller: ControllerSchema.optional(),
    }),
    /** CR 701.22: "Whenever you clash [and win], ..." */
    z.strictObject({
      kind: z.literal('youClash'),
      wonOnly: z.literal(true).optional(),
    }),
    /** CR 702.72: "When a <Subtype> is championed with this creature, ..." */
    z.strictObject({
      kind: z.literal('selfChampions'),
      subtype: z
        .string()
        .regex(/^[A-Za-z][A-Za-z0-9-]*$/u)
        .optional(),
    }),
    /** CR 509.1: "Whenever this creature blocks N or more creatures, ..." */
    z.strictObject({
      kind: z.literal('blocksAtLeast'),
      count: z.int().min(2).max(10),
    }),
    /** CR 701.8: "Whenever an opponent discards a card, ..." */
    z.strictObject({
      kind: z.literal('playerDiscards'),
      controller: ControllerSchema.optional(),
    }),
    /** CR 603.6c: "When <this> is put into a graveyard from anywhere, ..." */
    z.strictObject({
      kind: z.literal('selfPutIntoGraveyardFromAnywhere'),
    }),
    /** CR 509.1: "Whenever this creature blocks or becomes blocked by an equipped creature, ..." */
    z.strictObject({
      kind: z.literal('selfBlocksOrBecomesBlockedByEquippedCreature'),
    }),
    /** CR 119.3: "Whenever a white instant or sorcery spell causes you to gain life, ..." */
    z.strictObject({
      kind: z.literal('whiteInstantOrSorceryCausesLifeGain'),
    }),
    /** CR 701.19: "Whenever an opponent searches their library, ..." */
    z.strictObject({
      kind: z.literal('opponentSearchesLibrary'),
    }),
    /** CR 303.4: "Whenever an Aura becomes attached to this creature, ..." */
    z.strictObject({
      kind: z.literal('auraBecomesAttachedToSelf'),
    }),
    /** CR 702.110b: "When <this> exploits a creature, ..." */
    z.strictObject({
      kind: z.literal('selfExploits'),
    }),
    /** CR 702.110b: "Whenever a creature you control exploits a [nontoken | non-<Subtype> ]creature, ..." */
    z.strictObject({
      kind: z.literal('creatureYouControlExploits'),
      nontoken: z.literal(true).optional(),
      excludeSubtype: z.string().regex(SUBTYPE_PATTERN).optional(),
    }),
    /** CR 903.3 / CR 508.1: "Whenever a commander you control attacks, ..." (Keleth, Sunmane Familiar). */
    z.strictObject({
      kind: z.literal('commanderAttacks'),
    }),
    /** CR 603.2: "When <this> enters and whenever you cast a spell with mana value <N> or greater, ..." (Brinelin). */
    z.strictObject({
      kind: z.literal('selfEntersAndYouCast'),
      minManaValue: z.int().min(1).max(20),
    }),
    /** CR 303.4 / Curse: "Whenever a creature/land enchanted player controls enters, ..." */
    z.strictObject({
      kind: z.literal('enchantedPlayerPermanentEnters'),
      cardType: z.enum(['creature', 'land']),
    }),
    /** CR 508.3d / Curse: "Whenever enchanted player is attacked, ..." / "Whenever a player attacks enchanted player with one or more creatures, ..." */
    z.strictObject({
      kind: z.literal('enchantedPlayerIsAttacked'),
      oneOrMorePhrasing: z.literal(true).optional(),
    }),
    /** CR 508.3a / Curse: "Whenever a creature attacks enchanted player, ..." */
    z.strictObject({
      kind: z.literal('creatureAttacksEnchantedPlayer'),
    }),
    /** CR 601.2 / Curse: "Whenever enchanted player casts a spell [other than the first / copies], ..." */
    z.strictObject({
      kind: z.literal('enchantedPlayerCastsSpell'),
      nonFirstOrCopy: z.literal(true).optional(),
    }),
    /** CR 104.3 / Curse: "When enchanted player loses the game, ..." */
    z.strictObject({
      kind: z.literal('enchantedPlayerLosesGame'),
    }),
    /** CR 121.1 / Curse: "Whenever enchanted player/opponent draws a card, ..." */
    z.strictObject({
      kind: z.literal('enchantedPlayerDrawsCard'),
      opponentWord: z.literal(true).optional(),
    }),
    /** CR 700.4 / Curse: "Whenever a nontoken creature enchanted player controls dies, ..." */
    z.strictObject({
      kind: z.literal('enchantedPlayerNontokenCreatureDies'),
    }),
    /** CR 504 / 513 / Curse: "At the beginning of enchanted player's draw/end step, ..." */
    z.strictObject({
      kind: z.literal('enchantedPlayerStep'),
      step: z.enum(['draw', 'end']),
    }),
    /** CR 510.3a / Aura: "Whenever enchanted creature deals combat damage to a player, ..." */
    z.strictObject({
      kind: z.literal('enchantedCreatureDealsCombatDamageToPlayer'),
    }),
    /** CR 301.5c / Equipment: "Whenever this Equipment becomes unattached from a permanent, ..." */
    z.strictObject({
      kind: z.literal('selfBecomesUnattached'),
    }),
    /** CR 301.5 / Equipment: "Whenever a [legendary / 1/1] creature you control enters, ..." */
    z.strictObject({
      kind: z.literal('controlledCreatureEntersForAttach'),
      legendaryOnly: z.literal(true).optional(),
      exactPt: z.tuple([z.int().min(0).max(20), z.int().min(0).max(20)]).optional(),
    }),
    /** CR 301.5 / Equipment: "Whenever <this> or another Equipment you control enters, ..." */
    z.strictObject({
      kind: z.literal('selfOrOtherEquipmentEnters'),
    }),
    /** CR 508.3 / Equipment: "Whenever equipped creature and at least one other creature attack, ..." */
    z.strictObject({
      kind: z.literal('equippedCreatureAndAnotherAttack'),
    }),
    /** CR 510.3a / Equipment: "Whenever equipped creature deals combat damage, ..." (Umezawa's Jitte). */
    z.strictObject({
      kind: z.literal('equippedCreatureDealsCombatDamage'),
    }),
    /** CR 603.6a + 503.1a: "When this Aura/creature enters and at the beginning of your upkeep, ..." (Frenzied Fugue, Wildfire Devils). */
    z.strictObject({
      kind: z.literal('selfEntersOrYourUpkeep'),
      sourceNoun: z.enum(['aura', 'creature']).optional(),
    }),
    /** CR 509.1 / Magemark: "Whenever a creature you control that's enchanted becomes blocked, ..." */
    z.strictObject({
      kind: z.literal('enchantedControlledCreatureBecomesBlocked'),
    }),
    /** CR 709.5g: "When you unlock this door, ..." on a Room enchantment face. */
    z.strictObject({
      kind: z.literal('selfDoorUnlocked'),
    }),
    /** CR 701.12a: "Whenever a creature you control fights, ..." retaining that creature (Foe-Razer Regent). */
    z.strictObject({
      kind: z.literal('creatureFights'),
      controller: ControllerSchema.optional(),
    }),
    /** CR 509.1h: "Whenever one or more creatures an opponent controls attack you and aren't blocked, ..." retaining that opponent (Coveted Jewel). */
    z.strictObject({
      kind: z.literal('opponentCreaturesAttackYouUnblocked'),
    }),
    /** CR 700.9: "Whenever enchanted creature or another modified creature you control dies, ..." (One with the Kami). */
    z.strictObject({
      kind: z.literal('enchantedOrModifiedCreatureYouControlDies'),
    }),
    /** CR 603.6a / GY: "When a creature with MV >= N / a Ninja you control enters, ..." (Dragon Fangs cycle, Smoke Shroud). */
    z.strictObject({
      kind: z.literal('creatureEntersForGraveyardAuraAttach'),
      minManaValue: z.int().min(1).max(20).optional(),
      controlledSubtype: z.string().regex(SUBTYPE_PATTERN).optional(),
    }),
    /** CR 700.12: "Whenever you cast your first outlaw spell each turn, ..." (Discreet Retreat). */
    z.strictObject({
      kind: z.literal('youCastFirstOutlawSpellEachTurn'),
    }),
    /** CR 702.151: "Whenever this creature or equipped creature attacks / deals combat damage to a player / becomes blocked, ..." */
    z.strictObject({
      kind: z.literal('selfOrEquippedCreatureEvent'),
      event: z.enum(['attacks', 'dealsCombatDamageToPlayer', 'becomesBlocked']),
    }),
    /** CR 510 / 120: "Whenever enchanted creature deals [combat] damage [to a creature / to a player], ..." */
    z.strictObject({
      kind: z.literal('enchantedCreatureDealsDamage'),
      combatOnly: z.literal(true).optional(),
      toCreature: z.literal(true).optional(),
      toPlayer: z.literal(true).optional(),
    }),
    /** CR 120: "Whenever enchanted creature is dealt damage, ..." (Ragged Veins, Cryoshatter). */
    z.strictObject({
      kind: z.literal('enchantedCreatureIsDealtDamage'),
    }),
    /** CR 701.21: "Whenever enchanted creature becomes tapped, ..." (Insolence, Betrayal, Cryoshatter). */
    z.strictObject({
      kind: z.literal('enchantedCreatureBecomesTapped'),
    }),
    /** CR 508.1: "Whenever enchanted creature attacks, ..." (Extra Arms, Contempt). */
    z.strictObject({
      kind: z.literal('enchantedCreatureAttacks'),
    }),
    /** CR 509.1: "Whenever enchanted creature blocks or becomes blocked / becomes blocked, ..." */
    z.strictObject({
      kind: z.literal('enchantedCreatureBlocksOrBecomesBlocked'),
      blockedOnly: z.literal(true).optional(),
    }),
    /** CR 503 / 513: "At the beginning of the upkeep/end step of enchanted permanent's controller, ..." */
    z.strictObject({
      kind: z.literal('enchantedHostControllerStep'),
      step: z.enum(['upkeep', 'end']),
    }),
    /** CR 510.3a: "Whenever equipped creature deals combat damage to a player or battle, ..." (Beamtown Beatstick). */
    z.strictObject({
      kind: z.literal('equippedCreatureDealsCombatDamageToPlayerOrBattle'),
    }),
    /** CR 509.1: "Whenever equipped creature blocks [or becomes blocked by] a creature, ..." */
    z.strictObject({
      kind: z.literal('equippedCreatureBlocksCreature'),
      orBecomesBlocked: z.literal(true).optional(),
    }),
    /** CR 701.21: "Whenever equipped creature becomes tapped, ..." (Hawkeye's Bow). */
    z.strictObject({
      kind: z.literal('equippedCreatureBecomesTapped'),
    }),
    /** CR 301.5: "Whenever this Equipment becomes attached to a creature, ..." (Blade of Shared Souls, Enormous Energy Blade). */
    z.strictObject({
      kind: z.literal('selfBecomesAttachedToCreature'),
    }),
    /** CR 301.5: "Whenever a creature you control with mana value N or greater enters, ..." (Doc Ock's Tentacles). */
    z.strictObject({
      kind: z.literal('controlledCreatureWithMinMvEntersForAttach'),
      minManaValue: z.int().min(1).max(20),
    }),
    /** CR 603.6c: "Whenever a [cardType] card is put into [a/your/an opponent's] graveyard from anywhere, ..." (Vulturous Zombie, Centaur Vinecrasher). */
    z.strictObject({
      kind: z.literal('cardPutIntoGraveyardFromAnywhere'),
      whose: ControllerSchema.optional(),
      cardType: CardKindSchema.optional(),
    }),
    /** CR 603.10: "When the creature put onto the battlefield with this enchantment dies, ..." (Diabolic Servitude). */
    z.strictObject({
      kind: z.literal('linkedReanimatedCreatureDies'),
      sourceNoun: z.enum(['enchantment', 'artifact', 'creature', 'permanent']).optional(),
    }),
    /** CR 700.13: "Whenever you / an opponent commit(s) a crime [during your turn], ..." */
    z.strictObject({
      kind: z.literal('commitCrime'),
      controller: ControllerSchema.optional(),
      duringYourTurn: z.literal(true).optional(),
    }),
    /** CR 700.13: "Whenever you expend N, ..." */
    z.strictObject({
      kind: z.literal('expend'),
      amount: z.int().min(1).max(20),
    }),
    /** CR 702.29: "Whenever you / a player / an opponent cycles [another] card, ..." */
    z.strictObject({
      kind: z.literal('cycles'),
      controller: ControllerSchema.optional(),
      other: z.literal(true).optional(),
    }),
    /** CR 120.3: "Whenever a source you control deals noncombat damage to an opponent / an opponent is dealt noncombat damage, ..." */
    z.strictObject({
      kind: z.literal('noncombatDamageToOpponent'),
      sourceController: z.literal('you').optional(),
      oneOrMore: z.literal(true).optional(),
    }),
    /** CR 120.3: "Whenever you're dealt damage" / "Whenever an opponent is dealt N or more damage by a single source". */
    z.strictObject({
      kind: z.literal('playerDealtDamage'),
      controller: ControllerSchema,
      minSingleSourceDamage: z.int().min(2).max(20).optional(),
    }),
    /** CR 701.28: "Whenever a permanent you control transforms [or enters transformed], ..." */
    z.strictObject({
      kind: z.literal('permanentTransformed'),
      controller: ControllerSchema.optional(),
      orEntersTransformed: z.literal(true).optional(),
    }),
    /** CR 603.6c: "Whenever a permanent is returned to your hand, ..." */
    z.strictObject({
      kind: z.literal('permanentReturnedToHand'),
      toWhose: ControllerSchema,
    }),
    /** CR 603.6c: "Whenever [one or more] [type] card(s) are put into your graveyard from your library / anywhere". */
    z.strictObject({
      kind: z.literal('cardsPutIntoGraveyardFromLibrary'),
      whose: ControllerSchema.optional(),
      cardType: z.enum(['land', 'creature', 'artifact', 'permanent']).optional(),
      fromAnywhere: z.literal(true).optional(),
      oneOrMore: z.literal(true).optional(),
    }),
    /** CR 305.1: "Whenever an opponent plays a land, ..." */
    z.strictObject({
      kind: z.literal('playerPlaysLand'),
      controller: ControllerSchema.optional(),
    }),
    /** CR 701.20: "Whenever a spell or ability causes a player to shuffle their library, ..." */
    z.strictObject({
      kind: z.literal('playerShufflesLibrary'),
      controller: ControllerSchema.optional(),
    }),
    /** CR 406: "Whenever one or more cards are put into exile from your library and/or your graveyard, ..." */
    z.strictObject({
      kind: z.literal('cardsExiledFromLibraryOrGraveyard'),
    }),
    /** CR 702.100: "Whenever this creature evolves, ..." */
    z.strictObject({
      kind: z.literal('selfEvolved'),
    }),
    /** CR 702.142: "Whenever you activate a boast ability, ..." */
    z.strictObject({
      kind: z.literal('playerActivatesBoast'),
    }),
    /** CR 119: "Whenever you gain or lose life during your turn, ..." */
    z.strictObject({
      kind: z.literal('gainsOrLosesLifeDuringYourTurn'),
    }),
    /** CR 701.40: "Whenever a creature you control explores a land card, ..." */
    z.strictObject({
      kind: z.literal('creatureExploresLand'),
      controller: ControllerSchema.optional(),
    }),
    /** CR 903.3: "Whenever a commander you control enters or attacks, ..." */
    z.strictObject({
      kind: z.literal('commanderEntersOrAttacks'),
    }),
    /** CR 701.21: "Whenever you tap an untapped creature an opponent controls, ..." */
    z.strictObject({
      kind: z.literal('youTapOpponentCreature'),
    }),
    /** CR 714.4: "Whenever the final chapter ability of a Saga you control resolves, ..." */
    z.strictObject({
      kind: z.literal('sagaFinalChapterResolves'),
    }),
    DayNightTransitionTriggerSchema,
    FacedDilemmaTriggerSchema,
    ControlledChosenTypeEntersOrAttacksTriggerSchema,
  ])
  .superRefine((event, ctx) => {
    if (event.kind === 'damageDealt' && event.source !== undefined && event.combatOnly === true) {
      ctx.addIssue({
        code: 'custom',
        path: ['combatOnly'],
        message: 'combatOnly is incompatible with a spell damage source',
      });
    }
    if (!('subject' in event) || event.subject === undefined) return;
    if ('duringOpponentsTurn' in event && event.duringOpponentsTurn === true && event.kind !== 'casts') {
      ctx.addIssue({
        code: 'custom',
        path: ['duringOpponentsTurn'],
        message: 'duringOpponentsTurn is legal only on a casts event',
      });
    }
    if ('chosenColor' in event && event.chosenColor === true && event.kind !== 'casts') {
      ctx.addIssue({
        code: 'custom',
        path: ['chosenColor'],
        message: 'chosenColor is legal only on a casts event',
      });
    }
    if (
      'orSelfEnters' in event &&
      event.orSelfEnters === true &&
      !(
        (event.kind === 'turnedFaceUp' || event.kind === 'combatDamageToPlayer') &&
        event.subject.self === true
      )
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['orSelfEnters'],
        message: 'orSelfEnters is legal only on a self turnedFaceUp or self combatDamageToPlayer event',
      });
    }
    if (
      'orSelfDies' in event &&
      event.orSelfDies === true &&
      !(event.kind === 'attacks' && event.subject.self === true)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['orSelfDies'],
        message: 'orSelfDies is legal only on a self attacks event',
      });
    }
    if (event.kind !== 'casts') {
      const rec = event as Record<string, unknown>;
      for (const castOnlyKey of [
        'firstDuringOpponentsTurn',
        'multicolored',
        'spiritOrArcane',
        'fromLibrary',
        'fromExile',
        'targetingSelf',
        'targetingOnlySelf',
        'firstNoncreatureOfTurn',
      ] as const) {
        if (rec[castOnlyKey] === true) {
          ctx.addIssue({
            code: 'custom',
            path: [castOnlyKey],
            message: `${castOnlyKey} is legal only on a casts event`,
          });
        }
      }
    }
    if (event.kind !== 'tapsForMana') {
      const rec = event as Record<string, unknown>;
      for (const tapManaOnlyKey of ['basicOnly', 'chosenColorMana', 'sameNameAsLinkedExile'] as const) {
        if (rec[tapManaOnlyKey] === true) {
          ctx.addIssue({
            code: 'custom',
            path: [tapManaOnlyKey],
            message: `${tapManaOnlyKey} is legal only on a tapsForMana event`,
          });
        }
      }
    }
    if ('fromHand' in event && event.fromHand === true && event.kind !== 'casts') {
      ctx.addIssue({
        code: 'custom',
        path: ['fromHand'],
        message: 'fromHand is legal only on a casts event',
      });
    }
    if ('nthSpellThisTurn' in event && event.nthSpellThisTurn !== undefined && event.kind !== 'casts') {
      ctx.addIssue({
        code: 'custom',
        path: ['nthSpellThisTurn'],
        message: 'nthSpellThisTurn is legal only on a casts event',
      });
    }
    if (
      'duringYourTurn' in event &&
      event.duringYourTurn === true &&
      !['casts', 'enters', 'dies', 'leaves', 'sacrifices'].includes(event.kind)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['duringYourTurn'],
        message: 'duringYourTurn is legal only on casts, enters, dies, leaves, or sacrifices events',
      });
    }
    if ('noManaSpent' in event && event.noManaSpent === true && event.kind !== 'casts') {
      ctx.addIssue({
        code: 'custom',
        path: ['noManaSpent'],
        message: 'noManaSpent is legal only on a casts event',
      });
    }
    if (
      'orSelfLeaves' in event &&
      event.orSelfLeaves === true &&
      (event.kind !== 'enters' || event.subject.self !== true)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['orSelfLeaves'],
        message: 'orSelfLeaves is legal only on a self enters event',
      });
    }
    if (
      'orExiledFromBattlefield' in event &&
      event.orExiledFromBattlefield === true &&
      (event.kind !== 'dies' || event.subject.self !== true)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['orExiledFromBattlefield'],
        message: 'orExiledFromBattlefield is legal only on a self dies event',
      });
    }
    if (
      event.subject.chosenCreatureType === true &&
      event.kind !== 'casts' &&
      event.kind !== 'enters' &&
      event.kind !== 'dies'
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['subject', 'chosenCreatureType'],
        message: 'chosenCreatureType is legal only on casts, enters, or dies events',
      });
    }
    if (event.subject.attacking === true && event.kind !== 'dies') {
      ctx.addIssue({
        code: 'custom',
        path: ['subject', 'attacking'],
        message: 'attacking is legal only on a dies event',
      });
    }
    if (event.subject.damagedBySourceThisTurn === true && event.kind !== 'dies') {
      ctx.addIssue({
        code: 'custom',
        path: ['subject', 'damagedBySourceThisTurn'],
        message: 'damagedBySourceThisTurn is legal only on a dies event',
      });
    }
    const {
      filter,
      self,
      orEnchanted,
      other,
      controller,
      nontoken,
      token,
      withCounter,
      anyCounter,
      oneOrMore,
    } = event.subject;
    // Only admit words that the renderer, kernel and Forge selector all preserve.
    if (
      (token && nontoken) ||
      (token &&
        (!['enters', 'dies', 'leaves', 'sacrifices', 'attacks', 'combatDamageToPlayer'].includes(
          event.kind,
        ) ||
          self ||
          filter.orSelf)) ||
      (withCounter !== undefined &&
        event.kind !== 'dies' &&
        event.kind !== 'combatDamageToPlayer' &&
        event.kind !== 'becomesTarget') ||
      (anyCounter === true && event.kind !== 'dies' && event.kind !== 'combatDamageToPlayer') ||
      (oneOrMore &&
        (!['attacks', 'combatDamageToPlayer', 'enters', 'dies', 'leaves', 'sacrifices'].includes(
          event.kind,
        ) ||
          self ||
          filter.orSelf)) ||
      (orEnchanted &&
        (!self ||
          (event.kind !== 'attacks' && event.kind !== 'combatDamageToPlayer' && event.kind !== 'dies'))) ||
      (nontoken &&
        (!['enters', 'dies', 'leaves', 'sacrifices', 'attacks', 'combatDamageToPlayer'].includes(
          event.kind,
        ) ||
          self)) ||
      (self &&
        (other ||
          (controller !== undefined && event.kind !== 'tapsForMana') ||
          Object.keys(filter).length > 0 ||
          event.kind === 'casts')) ||
      (filter.orSelf && (!other || event.kind === 'casts' || Object.keys(filter).length === 1)) ||
      filter.subtypes?.some((subtype) => !/^[A-Za-z][A-Za-z0-9-]*$/.test(subtype)) ||
      (filter.allCardTypes !== undefined &&
        event.kind !== 'combatDamageToPlayer' &&
        event.kind !== 'enters') ||
      filter.combat !== undefined ||
      filter.dealtDamageThisTurn !== undefined ||
      filter.wasDealtDamageThisTurn !== undefined ||
      filter.levelUp !== undefined ||
      (event.kind === 'casts' &&
        (filter.cardTypes?.includes('land') ||
          filter.excludeCardTypes?.includes('land') ||
          filter.keywords !== undefined ||
          filter.excludeKeywords !== undefined)) ||
      (event.kind !== 'casts' && event.kind !== 'blocks' && filter.keywordAbilities !== undefined) ||
      (event.kind !== 'casts' &&
        (filter.cardTypes?.some((kind) => kind === 'instant' || kind === 'sorcery') ||
          filter.excludeCardTypes?.some((kind) => kind === 'instant' || kind === 'sorcery'))) ||
      (event.kind === 'countersPlaced' && self && other)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['subject', 'filter'],
        message: 'Unsupported filter for this trigger event',
      });
    }
  });

export type StructuredTrigger = z.infer<typeof StructuredTriggerSchema>;

const EMBLEM_EVENT_KINDS: readonly string[] = ['draws', 'casts', 'enters', 'phase', 'dies'];

export const EmblemTriggerEventSchema = StructuredTriggerSchema.refine(
  (event) =>
    EMBLEM_EVENT_KINDS.includes(event.kind) &&
    !(
      'subject' in event &&
      event.subject !== undefined &&
      (event.subject.self === true || event.subject.other === true || event.subject.filter.orSelf === true)
    ),
  {
    message: 'An emblem trigger watches draws, spells cast or permanents entering, never a source permanent',
  },
);
