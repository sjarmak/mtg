/**
 * Pareto 33C general CR-faithful effect family for Library Search, Graveyard, and Modal clusters:
 *
 * - Library search & Transmute (CR 701.19 / CR 702.53):
 *   - `searchLibrarySameManaValueAsSource` (Transmute: Dizzy Spell, Muddle the Mixture, Drift of Phantasms,
 *     Brainspoil, Dimir House Guard, Dimir Machinations, Shred Memory, Perplex, Tolaria West, etc.)
 *   - `discardToSearchSameManaValue` (Disciple of Deceit)
 *   - `searchLibraryAndGiveControlToOpponent` (Wishclaw Talisman)
 *   - `searchLibrarySameNameFromHandOrHellbent` (Infernal Tutor)
 *   - `putMatchingCardFromHandOntoBattlefield` (Stoneforge Mystic, Quicksilver Amulet, Elvish Piper)
 *   - `sacrificeLandThenSearchBasicLands` (Roiling Regrowth, Entish Restoration)
 *   - `thresholdSearchBasicLands` (Far Wanderings)
 *   - `eachPlayerMaySearchBasicLands` (Veteran Explorer, New Frontiers)
 *   - `replaceNonbasicsWithBasicLands` (From the Ashes, Wave of Vitriol)
 *   - `temptingOfferSearchOrReanimate` (Tempt with Discovery, Tempt with Immortality)
 *   - `searchLibraryAndCastFree` (Sunforger, free-cast library tutors)
 *   - `searchLibraryExileAndPlayUntilEot` (Thada Adel, Ugin -11)
 *   - `searchLibrarySubtypeOrNamedToBattlefield` (Nazahn, Revered Bladesmith)
 *
 * - Graveyard hate, mass return, reanimation & payoffs:
 *   - `exileFromGraveyardAdvanced` (Soul-Guide Lantern, Crypt Incursion, Binding of the Titans,
 *     Klothys, Graveyard Trespasser, Heritage Reclamation, Jack-o'-Lantern, etc.)
 *   - `returnAllMatchingFromGraveyard` (Aftermath Analyst, Splendid Reclamation, Will of the Sultai,
 *     Gleancrawler, Fell Shepherd, Liliana Death Wielder -10, Calix -7, Grave Sifter)
 *   - `reanimateWithRiders` (Apprentice Necromancer, Grave Upheaval, Puppeteer Clique, Phyrexian Delver,
 *     Vigor Mortis, Beacon of Unrest, Obzedat's Aid, Bloodline Necromancer, Yore-Tiller Nephilim, Alesha,
 *     Shallow Grave, Corpse Dance, Reveillark, Proclamation of Rebirth, Agadeem's Awakening, Wake the Dead,
 *     Liliana Death's Majesty -3, Portal to Phyrexia, Metamorphosis Fanatic)
 *   - `returnGraveyardCardWithPayoff` (Morgue Burst, Dead Reckoning, Volcanic Vision, Return from Extinction,
 *     Raise the Draugr, Mausoleum Turnkey, Tasigur, Tariel, Deadbridge Chant, Greenwarden of Murasa,
 *     Cavalier of Thorns, Gamekeeper)
 *   - `shuffleGraveyardCardsIntoLibrary` (Quandrix Command, Endurance, Timetwister, Time Spiral)
 *   - `castTargetSpellFromGraveyardFree` (Memory Plunder, Sins of the Past, Wrexial)
 *   - `discardAndDrawCreateTokensPerNonland` (Seasoned Pyromancer)
 *   - `counterSpellToLibraryTop` (Memory Lapse)
 *   - `thresholdAddMana` (Cabal Ritual)
 *   - `exileTopChooseOnePlayThisTurn` (Magmatic Channeler, Jaya -1)
 *
 * - Modal & high-leverage shared clauses:
 *   - `targetPlayerDiscardsHandDrawsSame` (Collective Defiance)
 *   - `targetOpponentSacrificesAttackingCreature` (Blessed Alliance, Wing Shards, Entrapment Maneuver)
 *   - `ownerPutsTargetOnTopOrBottomOfLibrary` (Run Ashore, Riverwalk Technique)
 *   - `tapPermanentLockActivatedAbilitiesThisTurn` (Koma, Cosmos Serpent)
 *   - `destroyAllBySubtype` (Crux of Fate, Liliana Death's Majesty -7)
 *   - `targetOpponentExilesFromHand` (Aim for the Head, Perfect Intimidation)
 *   - `dealDamageEachCreatureAndPlaneswalker` (Brotherhood's End, Burn Down the House)
 *   - `dealDamageEqualToControlledCreatures` (Cabaretti Charm, Coordinated Maneuver)
 *   - `bounceTargetAndControllerLosesLife` (Clutch of the Undercity)
 *   - `eachOpponentLosesLifePerCreatureTheyControl` (Netherborn Phalanx)
 *   - `returnAllOtherNonlandPermanentsToHands` (Kederekt Leviathan)
 */
import { z } from 'zod';
import { CardFilterSchema } from '../card-filter';
import { TargetSpecSchema } from '../targets';
import { numberWord, withArticle } from '../text-util';
import {
  COLOR_WORDS,
  ColorSchema,
  KEYWORD_PRINT_NAMES,
  KeywordSchema,
  ManaColorSchema,
  SUBTYPE_PATTERN,
} from '../vocabulary';
import { defineEffectKind } from './family';

const noParams = () => [];

const SimpleTokenSchema = z.strictObject({
  name: z.string().min(1).max(40),
  power: z.int().min(0).max(20),
  toughness: z.int().min(0).max(20),
  colors: z.array(ColorSchema).max(5),
  subtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).min(1).max(3),
  keywords: z.array(KeywordSchema).max(3),
  artifact: z.literal(true).optional(),
});

function renderSimpleToken(spec: z.infer<typeof SimpleTokenSchema>): string {
  const colorText =
    spec.colors.length === 0 ? 'colorless' : spec.colors.map((c) => COLOR_WORDS[c]).join(' and ');
  const artText = spec.artifact === true ? ' artifact' : '';
  const kwText =
    spec.keywords.length === 0
      ? ''
      : ` with ${spec.keywords.map((k) => KEYWORD_PRINT_NAMES[k]).join(' and ')}`;
  return `a ${String(spec.power)}/${String(spec.toughness)} ${colorText} ${spec.subtypes.join(' ')}${artText} creature token${kwText}`;
}

function renderCardFilterSummary(filter: z.infer<typeof CardFilterSchema>, plural: boolean): string {
  const parts: string[] = [];
  if (filter.supertypes?.length) parts.push(filter.supertypes.join(' '));
  if (filter.colorless === true) parts.push('colorless');
  if (filter.colors?.length) parts.push(filter.colors.map((c) => COLOR_WORDS[c]).join(' or '));
  if (filter.excludeCardTypes?.length) {
    parts.push(filter.excludeCardTypes.map((t) => `non${t}`).join(' '));
  }
  if (filter.subtypes?.length) parts.push(filter.subtypes.join(' or '));
  if (filter.cardTypes?.length) parts.push(filter.cardTypes.join(' or '));
  const suffix = plural ? 'cards' : 'card';
  return parts.length > 0 ? `${parts.join(' ')} ${suffix}` : suffix;
}

export const pareto33cSearchModalFamily = [
  // =========================================================================
  // Zero-field kinds (auto-compacted into ZeroFieldFamilyEffectKind)
  // =========================================================================

  /** CR 702.53: Transmute hand-activated search for a card with the same mana value as source. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('searchLibrarySameManaValueAsSource'),
    }),
    render: () =>
      'Search your library for a card with the same mana value as this card, reveal it, put it into your hand, then shuffle.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'libraryDig' },
  }),

  /** Disciple of Deceit: may discard a nonland card; if you do, search library for same MV to hand. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('discardToSearchSameManaValue'),
    }),
    render: () =>
      'You may discard a nonland card. If you do, search your library for a card with the same mana value as that card, reveal it, put it into your hand, then shuffle.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'libraryDig' },
  }),

  /** Wishclaw Talisman: search library for a card to hand, shuffle, opponent gains control of source. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('searchLibraryAndGiveControlToOpponent'),
    }),
    render: () =>
      'Search your library for a card, put it into your hand, then shuffle. An opponent gains control of this artifact.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'libraryDig' },
  }),

  /** Infernal Tutor: reveal a card from hand and search same name; Hellbent searches any card. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('searchLibrarySameNameFromHandOrHellbent'),
    }),
    render: () =>
      'Reveal a card from your hand. Search your library for a card with the same name as that card, reveal it, put it into your hand, then shuffle.\nHellbent — If you have no cards in hand, instead search your library for a card, put it into your hand, then shuffle.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'libraryDig' },
  }),

  /** Netherborn Phalanx: each opponent loses 1 life for each creature they control. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('eachOpponentLosesLifePerCreatureTheyControl'),
    }),
    render: () => 'Each opponent loses 1 life for each creature they control.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  /** Kederekt Leviathan: return all other nonland permanents to their owners' hands. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('returnAllOtherNonlandPermanentsToHands'),
    }),
    render: () => "Return all other nonland permanents to their owners' hands.",
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  /** Memory Lapse: counter target spell; if countered, put it on top of owner's library instead of graveyard. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('counterSpellToLibraryTop'),
    }),
    render: () =>
      "Counter target spell. If that spell is countered this way, put it on top of its owner's library instead of into that player's graveyard.",
    rules: {
      generatableTargets: [],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  // =========================================================================
  // Target-only kinds (auto-compacted into TargetOnlyFamilyEffectKind)
  // =========================================================================

  /** Collective Defiance mode 1: target player discards all cards in their hand, then draws that many. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('targetPlayerDiscardsHandDrawsSame'),
      target: TargetSpecSchema,
    }),
    render: () => 'Target player discards all the cards in their hand, then draws that many cards.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPlayer', 'targetOpponent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  /** Blessed Alliance mode 3 / Wing Shards / Entrapment Maneuver: target player/opponent sacrifices an attacking creature. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('targetOpponentSacrificesAttackingCreature'),
      target: TargetSpecSchema,
    }),
    render: (effect) =>
      `${effect.target.kind === 'targetOpponent' ? 'Target opponent' : 'Target player'} sacrifices an attacking creature of their choice.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPlayer', 'targetOpponent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  /** Run Ashore / Riverwalk Technique: owner of target nonland permanent puts it on top or bottom of library. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('ownerPutsTargetOnTopOrBottomOfLibrary'),
      target: TargetSpecSchema,
    }),
    render: () =>
      'The owner of target nonland permanent puts it on their choice of the top or bottom of their library.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPermanent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  /** Koma mode 1: tap target permanent; its activated abilities can't be activated this turn. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('tapPermanentLockActivatedAbilitiesThisTurn'),
      target: TargetSpecSchema,
    }),
    render: () => "Tap target permanent. Its activated abilities can't be activated this turn.",
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPermanent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  // =========================================================================
  // Parameterized Library Search kinds
  // =========================================================================

  /** Roiling Regrowth / Entish Restoration: sacrifice a land, search for up to N basic lands tapped. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('sacrificeLandThenSearchBasicLands'),
      count: z.int().min(1).max(6),
      enhancedCount: z.int().min(2).max(6).optional(),
      enhancedCondition: z.literal('ferocious').optional(),
      tapped: z.literal(true).optional(),
    }),
    render: (effect) => {
      const tap = effect.tapped === true ? ' tapped' : '';
      const base = `Sacrifice a land. Search your library for up to ${numberWord(effect.count)} basic land cards, put them onto the battlefield${tap}, then shuffle.`;
      if (effect.enhancedCondition === 'ferocious' && effect.enhancedCount !== undefined) {
        return `${base} If you control a creature with power 4 or greater, instead search your library for up to ${numberWord(effect.enhancedCount)} basic land cards, put them onto the battlefield${tap}, then shuffle.`;
      }
      return base;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'libraryDig' },
  }),

  /** Far Wanderings: search basic land tapped; Threshold searches up to N basic lands tapped instead. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('thresholdSearchBasicLands'),
      baseCount: z.int().min(1).max(4),
      thresholdCount: z.int().min(2).max(6),
      tapped: z.literal(true).optional(),
    }),
    render: (effect) => {
      const tap = effect.tapped === true ? ' tapped' : '';
      const baseQty =
        effect.baseCount === 1
          ? 'a basic land card, put that card'
          : `up to ${numberWord(effect.baseCount)} basic land cards, put them`;
      return `Search your library for ${baseQty} onto the battlefield${tap}, then shuffle.\nThreshold — If there are seven or more cards in your graveyard, instead search your library for up to ${numberWord(effect.thresholdCount)} basic land cards, put them onto the battlefield${tap}, then shuffle.`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'libraryDig' },
  }),

  /** Veteran Explorer / New Frontiers: each player may search for up to N basic land cards onto battlefield. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('eachPlayerMaySearchBasicLands'),
      count: z.int().min(1).max(6),
      upTo: z.literal(true).optional(),
      tapped: z.literal(true).optional(),
    }),
    render: (effect) => {
      const qty =
        effect.count === 1
          ? 'a basic land card, put it'
          : `${effect.upTo === true ? 'up to ' : ''}${numberWord(effect.count)} basic land cards, put them`;
      const tap = effect.tapped === true ? ' tapped' : '';
      return `Each player may search their library for ${qty} onto the battlefield${tap}, then shuffle.`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'libraryDig' },
  }),

  /** From the Ashes / Wave of Vitriol: destroy/sacrifice nonbasics (and artifacts/enchantments) and replace with basic lands. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('replaceNonbasicsWithBasicLands'),
      mode: z.enum(['destroyNonbasicLands', 'sacrificeArtifactsEnchantmentsNonbasicLands']),
      tapped: z.literal(true).optional(),
    }),
    render: (effect) => {
      const tap = effect.tapped === true ? ' tapped' : '';
      if (effect.mode === 'destroyNonbasicLands') {
        return `Destroy all nonbasic lands. For each land destroyed this way, its controller may search their library for a basic land card and put it onto the battlefield${tap}. Then each player who searched their library this way shuffles.`;
      }
      return `Each player sacrifices all artifacts, enchantments, and nonbasic lands they control. For each land sacrificed this way, its controller may search their library for a basic land card and put it onto the battlefield${tap}. Then each player who searched their library this way shuffles.`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'libraryDig' },
  }),

  /** Tempt with Discovery / Tempt with Immortality: Tempting offer search land or reanimate creature. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('temptingOfferSearchOrReanimate'),
      mode: z.enum(['searchLandToBattlefield', 'reanimateCreature']),
    }),
    render: (effect) =>
      effect.mode === 'searchLandToBattlefield'
        ? 'Tempting offer — Search your library for a land card and put it onto the battlefield. Each opponent may search their library for a land card and put it onto the battlefield. For each opponent who searches a library this way, search your library for a land card and put it onto the battlefield. Then each player who searched a library this way shuffles.'
        : 'Tempting offer — Return a creature card from your graveyard to the battlefield. Each opponent may return a creature card from their graveyard to the battlefield. For each opponent who does, return a creature card from your graveyard to the battlefield.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'libraryDig' },
  }),

  /** Sunforger / free-cast library search: search for a matching card and cast it without paying its mana cost. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('searchLibraryAndCastFree'),
      filter: CardFilterSchema,
      maxManaValue: z.int().min(0).max(20).optional(),
      unattachSource: z.literal(true).optional(),
    }),
    render: (effect) => {
      const noun = withArticle(renderCardFilterSummary(effect.filter, false));
      const mv =
        effect.maxManaValue !== undefined ? ` with mana value ${String(effect.maxManaValue)} or less` : '';
      return `Search your library for ${noun}${mv} and cast that card without paying its mana cost. Then shuffle.`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'libraryDig' },
  }),

  /** Thada Adel / Ugin -11: search a library for matching card(s), exile them, shuffle, play/cast until EOT. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('searchLibraryExileAndPlayUntilEot'),
      libraryScope: z.enum(['yourLibrary', 'damagedPlayerLibrary']),
      filter: CardFilterSchema,
      anyNumber: z.literal(true).optional(),
      withoutPayingManaCost: z.literal(true).optional(),
    }),
    render: (effect) => {
      const plural = effect.anyNumber === true;
      const noun = renderCardFilterSummary(effect.filter, plural);
      const qty = plural ? `any number of ${noun}` : withArticle(noun);
      const lib = effect.libraryScope === 'damagedPlayerLibrary' ? "that player's library" : 'your library';
      const shuf =
        effect.libraryScope === 'damagedPlayerLibrary' ? 'Then that player shuffles.' : 'then shuffle.';
      const playVerb =
        effect.withoutPayingManaCost === true
          ? `cast ${plural ? 'those cards' : 'that card'} without paying ${plural ? 'their mana costs' : 'its mana cost'}`
          : `play ${plural ? 'those cards' : 'that card'}`;
      if (effect.libraryScope === 'damagedPlayerLibrary') {
        return `Search ${lib} for ${qty} and exile it. ${shuf} Until end of turn, you may ${playVerb}.`;
      }
      return `Search ${lib} for ${qty}, exile ${plural ? 'them' : 'it'}, ${shuf} Until end of turn, you may ${playVerb}.`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'libraryDig' },
  }),

  /** Nazahn, Revered Bladesmith: search for subtype card; if named card, put onto battlefield, else hand. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('searchLibrarySubtypeOrNamedToBattlefield'),
      subtype: z.string().regex(SUBTYPE_PATTERN),
      cardName: z.string().min(1).max(80),
    }),
    render: (effect) =>
      `Search your library for ${withArticle(effect.subtype)} card and reveal it. If you reveal a card named ${effect.cardName} this way, put it onto the battlefield. Otherwise, put that card into your hand. Then shuffle.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'libraryDig' },
  }),

  // =========================================================================
  // Parameterized Graveyard kinds
  // =========================================================================

  /**
   * Generalized graveyard exile:
   * - `upToTarget`: Exile up to N target cards from graveyards (optional life/drain per creature card exiled)
   * - `eachOpponentsGraveyard`: Exile each opponent's graveyard (Soul-Guide Lantern)
   * - `allMatchingTargetPlayerGainLife`: Exile all matching cards from target player's graveyard, gain life per card (Crypt Incursion)
   * - `targetCardConditionalManaOrDrain`: Exile target card from a graveyard; if land add color, else drain (Klothys)
   */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('exileFromGraveyardAdvanced'),
      mode: z.enum([
        'upToTarget',
        'eachOpponentsGraveyard',
        'allMatchingTargetPlayerGainLife',
        'targetCardConditionalManaOrDrain',
      ]),
      target: TargetSpecSchema.optional(),
      count: z.int().min(1).max(10).optional(),
      filter: CardFilterSchema.optional(),
      lifePerCard: z.int().min(1).max(10).optional(),
      drainIfCreature: z.int().min(1).max(10).optional(),
      manaColors: z.array(ManaColorSchema).min(1).max(5).optional(),
      sourceName: z.string().min(1).max(60).optional(),
    }),
    render: (effect) => {
      switch (effect.mode) {
        case 'eachOpponentsGraveyard':
          return "Exile each opponent's graveyard.";
        case 'allMatchingTargetPlayerGainLife': {
          const noun = effect.filter ? renderCardFilterSummary(effect.filter, true) : 'cards';
          const life = effect.lifePerCard ?? 1;
          return `Exile all ${noun} from target player's graveyard. You gain ${String(life)} life for each card exiled this way.`;
        }
        case 'targetCardConditionalManaOrDrain': {
          const colors = (effect.manaColors ?? ['R', 'G']).map((c) => `{${c}}`).join(' or ');
          const drain = effect.drainIfCreature ?? 2;
          const src = effect.sourceName ?? 'This permanent';
          return `Exile target card from a graveyard. If it was a land card, add ${colors}. Otherwise, you gain ${String(drain)} life and ${src} deals ${String(drain)} damage to each opponent.`;
        }
        case 'upToTarget': {
          const n = effect.count ?? 1;
          const base =
            n === 1
              ? 'Exile up to one target card from a graveyard.'
              : `Exile up to ${numberWord(n)} target cards from graveyards.`;
          if (effect.drainIfCreature !== undefined) {
            const d = effect.drainIfCreature;
            const lead =
              n === 1 ? 'If a creature card was exiled this way' : 'For each creature card exiled this way';
            return `${base} ${lead}, each opponent loses ${String(d)} life and you gain ${String(d)} life.`;
          }
          if (effect.lifePerCard !== undefined) {
            return `${base} For each creature card exiled this way, you gain ${String(effect.lifePerCard)} life.`;
          }
          return base;
        }
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPlayer', 'targetOpponent', 'targetCardInAGraveyard'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
    listings: { targetCount: true },
  }),

  /**
   * Generalized batch graveyard creature return:
   * - `putFromBattlefieldThisTurn`: return all creature cards in your GY put there from battlefield this turn (Gleancrawler, Fell Shepherd)
   * - `eachPlayerChooseType`: each player chooses a creature type and returns any number of cards of that type from their GY to hand (Grave Sifter)
   */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('returnGraveyardCreaturesBatch'),
      mode: z.enum(['putFromBattlefieldThisTurn', 'eachPlayerChooseType']),
    }),
    render: (effect) =>
      effect.mode === 'eachPlayerChooseType'
        ? 'Each player chooses a creature type and returns any number of cards of that type from their graveyard to their hand.'
        : 'Return to your hand all creature cards in your graveyard that were put there from the battlefield this turn.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /**
   * Generalized CR-faithful reanimation with optional riders:
   * - haste, tappedAndAttacking, delayedLeave (sacrifice/exile/returnToHand at next end step)
   * - extraColor / extraSubtype (Liliana -3, Portal to Phyrexia)
   * - shuffleSelfIntoLibrary (Beacon of Unrest), loseLifeEqualToMv (Phyrexian Delver)
   * - counterIfColorSpent (Vigor Mortis), lifelinkCounter (Metamorphosis Fanatic)
   * - topOfGraveyard (Shallow Grave, Corpse Dance)
   * - distinctManaValueUpToX (Agadeem's Awakening) / upToCount / xTargets (Wake the Dead)
   */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('reanimateWithRiders'),
      target: TargetSpecSchema.optional(),
      graveyardScope: z.enum(['your', 'opponent', 'any']),
      cardFilter: CardFilterSchema.optional(),
      haste: z.literal(true).optional(),
      tappedAndAttacking: z.literal(true).optional(),
      delayedLeave: z.enum(['sacrifice', 'exile', 'returnToHand']).optional(),
      extraColor: ColorSchema.optional(),
      extraSubtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      shuffleSelfIntoLibrary: z.literal(true).optional(),
      loseLifeEqualToMv: z.literal(true).optional(),
      counterIfColorSpent: ColorSchema.optional(),
      topOfGraveyard: z.literal(true).optional(),
      lifelinkCounter: z.literal(true).optional(),
      distinctManaValueUpToX: z.literal(true).optional(),
      xTargets: z.literal(true).optional(),
      printedClause: z.string().min(1).max(320).optional(),
    }),
    render: (effect) => {
      if (effect.printedClause !== undefined) return effect.printedClause;
      if (effect.distinctManaValueUpToX === true) {
        return 'Return from your graveyard to the battlefield any number of target creature cards that each have a different mana value X or less.';
      }
      if (effect.topOfGraveyard === true) {
        const tail =
          effect.delayedLeave === 'exile' ? ' Exile it at the beginning of the next end step.' : '';
        return `Return the top creature card of your graveyard to the battlefield.${effect.haste === true ? ' That creature gains haste until end of turn.' : ''}${tail}`;
      }
      const noun = effect.cardFilter ? renderCardFilterSummary(effect.cardFilter, false) : 'creature card';
      const gy =
        effect.graveyardScope === 'your'
          ? 'your graveyard'
          : effect.graveyardScope === 'opponent'
            ? "an opponent's graveyard"
            : 'a graveyard';
      const lead =
        effect.graveyardScope === 'your'
          ? `Return target ${noun} from ${gy} to the battlefield`
          : `Put target ${noun} from ${gy} onto the battlefield under your control`;
      const parts = [
        `${lead}${effect.tappedAndAttacking === true ? ' tapped and attacking' : ''}${effect.lifelinkCounter === true ? ' with a lifelink counter on it' : ''}.`,
      ];
      if (effect.haste === true) parts.push('That creature gains haste.');
      if (effect.delayedLeave === 'sacrifice') {
        parts.push('At the beginning of the next end step, sacrifice it.');
      } else if (effect.delayedLeave === 'exile') {
        parts.push('At the beginning of your next end step, exile it.');
      } else if (effect.delayedLeave === 'returnToHand') {
        parts.push('Return it to your hand at the beginning of the next end step.');
      }
      if (effect.extraColor !== undefined && effect.extraSubtype !== undefined) {
        parts.push(
          `That creature is a ${COLOR_WORDS[effect.extraColor]} ${effect.extraSubtype} in addition to its other colors and types.`,
        );
      } else if (effect.extraSubtype !== undefined) {
        parts.push(`It's ${withArticle(effect.extraSubtype)} in addition to its other types.`);
      }
      if (effect.loseLifeEqualToMv === true) {
        parts.push("You lose life equal to that card's mana value.");
      }
      if (effect.counterIfColorSpent !== undefined) {
        parts.push(
          `If {${effect.counterIfColorSpent}} was spent to cast this spell, that creature enters with an additional +1/+1 counter on it.`,
        );
      }
      if (effect.shuffleSelfIntoLibrary === true) {
        parts.push("Shuffle this spell into its owner's library.");
      }
      return parts.join(' ');
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [
        'targetCardInYourGraveyard',
        'targetCardInOpponentsGraveyard',
        'targetCardInAGraveyard',
      ],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
    listings: { targetCount: true },
  }),

  /**
   * Generalized graveyard return with payoff / opponent choice / random / dies-exile:
   * - `damagePowerToAny`: return target creature card from your GY to hand, deal its power to any target (Morgue Burst)
   * - `topLibraryDamagePowerToCreature`: may put target creature card from GY on top of library; if so deal its power to target creature (Dead Reckoning)
   * - `damageMvToOpponentCreaturesExileSelf`: return target instant/sorcery from GY to hand, deal MV to each opponent creature, exile self (Volcanic Vision)
   * - `twoSharingCreatureType`: return two target creature cards sharing a creature type from your GY to hand (Return from Extinction, Raise the Draugr)
   * - `opponentChoiceFromYourGraveyard`: return creature/nonland card of opponent's choice from your GY to hand (Mausoleum Turnkey, Tasigur)
   * - `randomFromTargetOpponentGraveyardToBattlefield`: choose random creature card from target opponent's GY onto battlefield under your control (Tariel)
   * - `upkeepRandomCreatureBattlefieldElseHand`: choose random card in your GY; if creature battlefield else hand (Deadbridge Chant)
   * - `diesExileSelfThenReturnCard`: may exile source from GY; if you do, return target card from GY to hand/top/reveal-creature (Greenwarden, Cavalier of Thorns, Gamekeeper)
   */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('returnGraveyardCardWithPayoff'),
      mode: z.enum([
        'damagePowerToAny',
        'topLibraryDamagePowerToCreature',
        'damageMvToOpponentCreaturesExileSelf',
        'twoSharingCreatureType',
        'opponentChoiceFromYourGraveyard',
        'randomFromTargetOpponentGraveyardToBattlefield',
        'upkeepRandomCreatureBattlefieldElseHand',
        'diesExileSelfThenReturnCard',
      ]),
      target: TargetSpecSchema.optional(),
      millCount: z.int().min(1).max(10).optional(),
      destination: z.enum(['hand', 'libraryTop', 'revealUntilCreatureToBattlefield']).optional(),
      nonlandOnly: z.literal(true).optional(),
      sourceName: z.string().min(1).max(60).optional(),
    }),
    render: (effect) => {
      const src = effect.sourceName ?? 'This spell';
      switch (effect.mode) {
        case 'damagePowerToAny':
          return `Return target creature card from your graveyard to your hand. ${src} deals damage to any target equal to the power of the card returned this way.`;
        case 'topLibraryDamagePowerToCreature':
          return `You may put target creature card from your graveyard on top of your library. If you do, ${src} deals damage equal to that card's power to target creature.`;
        case 'damageMvToOpponentCreaturesExileSelf':
          return `Return target instant or sorcery card from your graveyard to your hand. ${src} deals damage equal to that card's mana value to each creature your opponents control. Exile ${src}.`;
        case 'twoSharingCreatureType':
          return 'Return two target creature cards that share a creature type from your graveyard to your hand.';
        case 'opponentChoiceFromYourGraveyard': {
          const mill =
            effect.millCount !== undefined ? `Mill ${numberWord(effect.millCount)} cards, then ` : '';
          const noun = effect.nonlandOnly === true ? 'a nonland card' : 'target creature card';
          const lead = mill ? `${mill}return` : 'Return';
          return `${lead} ${noun} of an opponent's choice from your graveyard to your hand.`;
        }
        case 'randomFromTargetOpponentGraveyardToBattlefield':
          return "Choose a creature card at random from target opponent's graveyard. Put that card onto the battlefield under your control.";
        case 'upkeepRandomCreatureBattlefieldElseHand':
          return "Choose a card at random in your graveyard. If it's a creature card, put it onto the battlefield. Otherwise, put it into your hand.";
        case 'diesExileSelfThenReturnCard': {
          if (effect.destination === 'libraryTop') {
            return 'You may exile this card. If you do, put another target card from your graveyard on top of your library.';
          }
          if (effect.destination === 'revealUntilCreatureToBattlefield') {
            return 'You may exile this card. If you do, reveal cards from the top of your library until you reveal a creature card. Put that card onto the battlefield and put all other cards revealed this way into your graveyard.';
          }
          return 'You may exile this card. If you do, return target card from your graveyard to your hand.';
        }
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCardInYourGraveyard', 'targetOpponent', 'anyTarget', 'targetCreature'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /**
   * Generalized graveyard-to-library reset/shuffle:
   * - `targetPlayerUpToN`: target player shuffles up to N target cards from their graveyard into library (Quandrix Command)
   * - `targetPlayerBottomRandom`: up to one target player puts all cards from their graveyard on bottom in random order (Endurance)
   * - `timetwister`: each player shuffles hand & graveyard into library, draws 7 (+ optional exileSelf & untapLands for Time Spiral)
   */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('shuffleGraveyardCardsIntoLibrary'),
      mode: z.enum(['targetPlayerUpToN', 'targetPlayerBottomRandom', 'timetwister']),
      target: TargetSpecSchema.optional(),
      count: z.int().min(1).max(10).optional(),
      exileSelf: z.literal(true).optional(),
      untapLands: z.int().min(1).max(10).optional(),
    }),
    render: (effect) => {
      if (effect.mode === 'targetPlayerUpToN') {
        return `Target player shuffles up to ${numberWord(effect.count ?? 3)} target cards from their graveyard into their library.`;
      }
      if (effect.mode === 'targetPlayerBottomRandom') {
        return 'Up to one target player puts all the cards from their graveyard on the bottom of their library in a random order.';
      }
      const prefix = effect.exileSelf === true ? 'Exile this spell. ' : '';
      const suffix =
        effect.untapLands !== undefined ? ` You untap up to ${numberWord(effect.untapLands)} lands.` : '';
      return `${prefix}Each player shuffles their hand and graveyard into their library, then draws seven cards.${suffix}`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPlayer', 'targetOpponent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
    listings: { targetCount: true },
  }),

  /** Memory Plunder / Sins of the Past / Wrexial: cast target instant or sorcery from graveyard free. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('castTargetSpellFromGraveyardFree'),
      target: TargetSpecSchema,
      graveyardScope: z.enum(['your', 'opponent', 'any']),
      exileIfWouldGoToGraveyard: z.literal(true).optional(),
      exileSelf: z.literal(true).optional(),
    }),
    render: (effect) => {
      const gy =
        effect.graveyardScope === 'your'
          ? 'your graveyard'
          : effect.graveyardScope === 'opponent'
            ? "an opponent's graveyard"
            : 'a graveyard';
      const ex1 =
        effect.exileIfWouldGoToGraveyard === true
          ? ' If that spell would be put into a graveyard, exile it instead.'
          : '';
      const ex2 = effect.exileSelf === true ? ' Exile this spell.' : '';
      return `You may cast target instant or sorcery card from ${gy} without paying its mana cost.${ex1}${ex2}`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [
        'targetCardInYourGraveyard',
        'targetCardInOpponentsGraveyard',
        'targetCardInAGraveyard',
      ],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
    listings: { targetCount: true },
  }),

  /** Seasoned Pyromancer: discard N, draw M, create token per nonland discarded. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('discardAndDrawCreateTokensPerNonland'),
      discardCount: z.int().min(1).max(7),
      drawCount: z.int().min(1).max(7),
      token: SimpleTokenSchema,
    }),
    render: (effect) =>
      `Discard ${numberWord(effect.discardCount)} ${effect.discardCount === 1 ? 'card' : 'cards'}, then draw ${numberWord(effect.drawCount)} ${effect.drawCount === 1 ? 'card' : 'cards'}. For each nonland card discarded this way, create ${renderSimpleToken(effect.token)}.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** Magmatic Channeler / Jaya -1: exile top N cards of library, choose one, may play this turn. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('exileTopChooseOnePlayThisTurn'),
      count: z.int().min(2).max(6),
    }),
    render: (effect) =>
      `Exile the top ${numberWord(effect.count)} cards of your library, then choose one of them. You may play that card this turn.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** Cabal Ritual: add base mana, or threshold mana instead if 7+ cards in your graveyard. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('thresholdAddMana'),
      baseMana: z.array(ManaColorSchema).min(1).max(6),
      thresholdMana: z.array(ManaColorSchema).min(2).max(10),
    }),
    render: (effect) =>
      `Add ${effect.baseMana.map((c) => `{${c}}`).join('')}.\nThreshold — Add ${effect.thresholdMana.map((c) => `{${c}}`).join('')} instead if there are seven or more cards in your graveyard.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
    listings: { mana: true },
  }),

  // =========================================================================
  // Parameterized Modal & Shared Clause kinds
  // =========================================================================

  /** Crux of Fate / Liliana Death's Majesty -7: destroy all [non-]<Subtype> creatures. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('destroyAllBySubtype'),
      subtype: z.string().regex(SUBTYPE_PATTERN),
      negated: z.literal(true).optional(),
      cantRegenerate: z.literal(true).optional(),
    }),
    render: (effect) => {
      const qual = effect.negated === true ? `non-${effect.subtype}` : effect.subtype;
      const tail = effect.cantRegenerate === true ? " They can't be regenerated." : '';
      return `Destroy all ${qual} creatures.${tail}`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  /** Aim for the Head / Perfect Intimidation: target opponent exiles N cards from their hand. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('targetOpponentExilesFromHand'),
      target: TargetSpecSchema,
      count: z.int().min(1).max(6),
    }),
    render: (effect) =>
      `Target opponent exiles ${numberWord(effect.count)} ${effect.count === 1 ? 'card' : 'cards'} from their hand.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetOpponent', 'targetPlayer'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  /** Brotherhood's End / Burn Down the House: deal N damage to each creature and each planeswalker. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('dealDamageEachCreatureAndPlaneswalker'),
      amount: z.int().min(1).max(20),
      sourceName: z.string().min(1).max(60).optional(),
    }),
    render: (effect) =>
      `${effect.sourceName ?? 'This spell'} deals ${String(effect.amount)} damage to each creature and each planeswalker.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  /** Cabaretti Charm / Coordinated Maneuver: deal damage equal to controlled creatures to target creature or planeswalker. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('dealDamageEqualToControlledCreatures'),
      target: TargetSpecSchema,
      sourceName: z.string().min(1).max(60).optional(),
    }),
    render: (effect) =>
      `${effect.sourceName ?? 'This spell'} deals damage equal to the number of creatures you control to target creature or planeswalker.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature', 'targetPermanent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  /** Clutch of the Undercity: return target permanent to owner's hand; its controller loses N life. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('bounceTargetAndControllerLosesLife'),
      target: TargetSpecSchema,
      lifeLoss: z.int().min(1).max(10),
    }),
    render: (effect) =>
      `Return target permanent to its owner's hand. Its controller loses ${String(effect.lifeLoss)} life.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPermanent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
] as const;
