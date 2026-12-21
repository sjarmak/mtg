/**
 * Pareto 39C — Pure, universal, CR-faithful DSL effect family for remaining
 * `choice.modal` and `attachment.equipment` blockers across Scryfall Paper 30k
 * and the Pinned Catalog:
 *
 * 1. `pareto39cModalChoiceSpell` — CR 700.2 / 601.2b / 601.2c / 702:
 *    Modal spell mode bodies (Kozilek's Command, Erebos's Intervention,
 *    Cabaretti Confluence, Riveteers Confluence, Brutal Command, Pyrrhic Strike,
 *    Go Nuts!, Murdock's Crusade, Widow's Bite, HULK SMASH!, Atlantis Attacks),
 *    budgeted/repeatable/random/typed modal spells (Pick Your Poison, Moment of
 *    Reckoning, Seek Bolas's Counsel, Jund 'Em Out, Who's That Praetor?,
 *    Mysterious Confluence, The Archenemy's Charm, Call Damage Control), and
 *    generalized "Choose ..." spells with Teamwork, Gift, Casualty, Addendum,
 *    Overload, Foretell, Retrace, Demonstrate, Flashback, dice rolling, or
 *    color/land-type/counter/word choices (Guild Pact, March from Velis Vel,
 *    Mystic Reflection, Unclaimed Blessing, Third Stage of Magic Design,
 *    Attempted Murder, Contractual Safeguard, Wyll's Reversal, May the Mana Be
 *    with You, March of Burgeoning Life, Longstalk Brawl, Winter's Chill,
 *    Reverent Mantra, Grisly Sigil, Song of Inspiration, March of Progress,
 *    Avatar's Wrath, Too Evil to Stay Dead, Officious Interrogation).
 *
 * 2. `pareto39cModalPermanentAndTrigger` — CR 602 / 603 / 700.2 / 714:
 *    Modal & choice creatures, Vehicles, artifacts, enchantments, Sagas, and
 *    pure-loyalty planeswalker abilities:
 *    - Modal creature/permanent/vehicle/DFC triggers & activations (Dr. Leonard
 *      "Bones" McCoy, Umaro, Bin Chicken, Ravager Wurm, Territorial Kavu,
 *      Sentinel of Lost Lore, Depth Defiler, Glissa Herald of Predation,
 *      Blizzard Specter, Gandalf, Henrika Domnathi, Kirin-Touched Orochi,
 *      Draconian Gate-Bot, Avengers Quinjet, Mindslaver Toolkit).
 *    - Non-bulleted choice permanents & triggers (Dauthi Voidwalker, Wreck
 *      Hunter, Turncoat Kunoichi, Sigarda's Vanguard, Raving Dead, Clay
 *      Champion, Captain Rex Nebula, Captain N'ghathrod, Fear of the Unknown,
 *      Star Athlete, Rocketship, Together Forever, Spiked Pit Trap, Scrying
 *      Glass).
 *    - Choice Sagas (The Inner Light, The Clone Saga, The Brothers' War, The
 *      Bears of Littjara, World War Hulk, The Three Seasons, The Day of the
 *      Doctor, Ascent of the Worthy, Medomai's Prophecy, The Apprentice's Folly,
 *      Blink).
 *    - Pure-loyalty planeswalker abilities (Jaya Fiery Negotiator, Elspeth
 *      Resplendent, Teferi Who Slows the Sunset, Tamiyo Field Researcher).
 *
 * 3. `pareto39cEquipmentAction` — CR 301.5 / 602 / 603 / 702.6:
 *    Equipment ETB/attach triggers, Job select, For Segovia!, Cloak+attach,
 *    Gift+attach, Mayhem+attach, Imprint, copy-Equipment entry, tutor-to-hand,
 *    mobilize X, myriad, mentor+shield, combat-damage triggers (Sword of Fire
 *    and Ice and War and Peace, Kusari-Gama, Spellbinder, Tinfoil Helm, Sort of
 *    _____ and _____), upkeep control grant (Assault Suit), tap/untap host
 *    (Sword of the Paruns), blood/bait/aim counter loops (Rakdos Riteknife,
 *    Fishing Pole, Hankyu), granted activations (Umbral Mantle, Swashbuckler's
 *    Whip, Surestrike Trident, Shuriken, Pathway Arrows, Plasma Caster,
 *    Karlov's Crossbow, Arcanum Things, Iron Man Armor, Cryptic Coat), and
 *    noncreature/third-draw counter scaling (Astrologian's Planisphere).
 *
 * 4. `pareto39cEquipmentStaticRule` — CR 301.5 / 604 / 613 / 614:
 *    Static, continuous, and replacement rules on Equipment: Sword of the
 *    Paruns tapped/untapped team buffs, Assault Suit attack/sacrifice shield,
 *    Avacyn's Collar lock & Shackle, Wizard's Staff trigger doubling & subtype
 *    Equip, Mirrormind Crown first-token copy replacement, Summoning Materia
 *    top-library look & creature casting, Multiclass Baldric party grants &
 *    prevention, Bride's Gown / Groom's Finery partner bonuses, Spy Kit names,
 *    Dancer's Chakrams commander lord, Tinfoil Helm multi-subtype protection,
 *    Sanctuary Blade chosen-color protection, Psychic Paper chosen name/type,
 *    Glowcap Lantern top-library look, Opaline Bracers Sunburst, and
 *    Unclaimed Battle Axe team conditional cost/keyword.
 */
import { z } from 'zod';
import { formatManaCost, ManaCostSchema } from '../mana';
import { TargetSpecSchema } from '../targets';
import { numberWord } from '../text-util';
import {
  COLOR_WORDS,
  ColorSchema,
  GRANTABLE_KEYWORD_PRINT_NAMES,
  GrantableKeywordSchema,
} from '../vocabulary';
import { defineEffectKind } from './family';

const noParams = () => [];

const PARETO39C_HAND_TARGETS = [
  'noTarget',
  'selfPermanent',
  'anyTarget',
  'targetCreature',
  'targetCreatureYouControl',
  'targetCreatureYouDontControl',
  'targetCreatureOpponentControls',
  'targetPlayer',
  'targetOpponent',
  'targetPermanent',
  'targetPermanentYouControl',
  'targetPermanentOpponentControls',
  'targetNonlandPermanentOpponentControls',
  'targetArtifactOrEnchantment',
  'targetCardInYourGraveyard',
  'targetCardInAGraveyard',
  'targetCardInOpponentsGraveyard',
] as const;

function formatSigned39c(n: number): string {
  return n < 0 ? String(n) : `+${String(n)}`;
}

function renderColors39c(colors: readonly z.infer<typeof ColorSchema>[]): string {
  if (colors.length === 0) return 'colorless';
  const words = colors.map((c) => COLOR_WORDS[c]);
  if (words.length === 1) return words[0]!;
  if (words.length === 2) return `${words[0]!} and ${words[1]!}`;
  return `${words.slice(0, -1).join(', ')}, and ${words[words.length - 1]!}`;
}

function renderGrantableKeywords39c(
  keywords: readonly (keyof typeof GRANTABLE_KEYWORD_PRINT_NAMES)[],
): string {
  const names = keywords.map((k) => GRANTABLE_KEYWORD_PRINT_NAMES[k]);
  if (names.length <= 1) return names[0] ?? '';
  if (names.length === 2) return `${names[0]!} and ${names[1]!}`;
  return `${names.slice(0, -1).join(', ')}, and ${names[names.length - 1]!}`;
}

export const pareto39cChoiceModalFamily = [
  // =========================================================================
  // 1. Modal & Choice Spells (CR 700.2 / 601.2b-c / 702)
  // =========================================================================
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto39cModalChoiceSpell'),
      mode: z.enum([
        // Modal spell mode bodies
        'targetPlayerScryXDraw',
        'exileCreatureMvLeqX',
        'exileUpToXGraveyardCards',
        'pumpMinusXAndGainXLife',
        'exileUpToTwiceXGraveyardCards',
        'createTokenCopyHasteSacEot',
        'exileArtifactOrEnchantment',
        'pumpPlayerCreaturesWithKeywords',
        'damageEachOpponentCreatureAndPlaneswalker',
        'putLandFromHandOrGraveyardTapped',
        'brutalCommandMode',
        'exilePermanentThreshold',
        'creatureDealsPowerDamageToOpponentCreature',
        'targetPlayerCreatesToken',
        'bounceOneOrTwoNonland',
        'destroyNoncreatureArtifact',
        // Whole-spell modal / random / budgeted / repeatable
        'budgetedRepeatableModal',
        'repeatableUpToNModal',
        'randomModalSpell',
        'chooseUpToTwoTypedGraveyardReturn',
        // Generalized "Choose ..." spells & casting mechanics
        'upkeepManaPactOrLose',
        'chooseNonbasicLandTypeCopyCreature',
        'chooseNonlegendaryCreatureNextEntryCopy',
        'chooseCreatureTeamCounterAndKeyword',
        'chooseWordCreateBlankTokens',
        'chooseCreatureRollXDice',
        'addendumAndSpreadCounterKind',
        'chooseSpellOrAbilityRollD20RetargetCopy',
        'demonstrateShocklandToken',
        'marchOfBurgeoningLife',
        'giftFishChooseAndFight',
        'wintersChillCombatChoice',
        'altCostExileColorProtection',
        'casualtyDamageAndLifeIfNoncombatDamaged',
        'chooseUpToTwoGyPermanentRollD20',
        'overloadCopyArtifactCreature',
        'airbendOtherCreaturesAndSilenceNonHand',
        'teamworkReanimateCreature',
        'escalatingTargetPlayersInvestigate',
      ]),
      subOp: z
        .enum([
          'gingerbrute',
          'bruteSuit',
          'theBruteAttach',
          'castBruteStrength',
          'creatureToughness',
          'enchantmentMv',
          'creatureMv',
          'pickYourPoison4',
          'momentOfReckoning',
          'seekBolasCounsel',
          'jundEmOut',
          'whosThatPraetor',
          'mysteriousConfluence',
          'archenemysCharm',
        ])
        .optional(),
      amount: z.int().min(0).max(20).optional(),
      power: z.int().min(-20).max(20).optional(),
      toughness: z.int().min(-20).max(20).optional(),
      threshold: z.int().min(1).max(20).optional(),
      budget: z.int().min(1).max(10).optional(),
      teamworkPower: z.int().min(1).max(10).optional(),
      casualtyPower: z.int().min(1).max(10).optional(),
      colors: z.array(ColorSchema).max(5).optional(),
      keywords: z.array(GrantableKeywordSchema).max(4).optional(),
      altManaCost: ManaCostSchema.optional(),
      countFrom: z.literal('chosenX').optional(),
      target: TargetSpecSchema.optional(),
    }),
    render: (effect) => {
      switch (effect.mode) {
        case 'targetPlayerScryXDraw':
          return 'Target player scries X, then draws a card.';
        case 'exileCreatureMvLeqX':
          return 'Exile target creature with mana value X or less.';
        case 'exileUpToXGraveyardCards':
          return 'Exile up to X target cards from graveyards.';
        case 'pumpMinusXAndGainXLife':
          return 'Target creature gets -X/-X until end of turn. You gain X life.';
        case 'exileUpToTwiceXGraveyardCards':
          return 'Exile up to twice X target cards from graveyards.';
        case 'createTokenCopyHasteSacEot':
          return "Create a token that's a copy of target creature you control. It gains haste. Sacrifice it at the beginning of the next end step.";
        case 'exileArtifactOrEnchantment':
          return 'Exile target artifact or enchantment.';
        case 'pumpPlayerCreaturesWithKeywords': {
          const p = formatSigned39c(effect.power ?? 1);
          const t = formatSigned39c(effect.toughness ?? 1);
          const kw = effect.keywords?.length
            ? ` and gain ${renderGrantableKeywords39c(effect.keywords)}`
            : '';
          return `Creatures target player controls get ${p}/${t}${kw} until end of turn.`;
        }
        case 'damageEachOpponentCreatureAndPlaneswalker':
          return `This spell deals ${String(effect.amount ?? 1)} damage to each creature and planeswalker you don't control.`;
        case 'putLandFromHandOrGraveyardTapped':
          return 'You may put a land card from your hand or graveyard onto the battlefield tapped.';
        case 'brutalCommandMode': {
          if (effect.subOp === 'gingerbrute') return 'Create a Gingerbrute token.';
          if (effect.subOp === 'bruteSuit') return 'Create a Brute Suit token.';
          if (effect.subOp === 'theBruteAttach')
            return 'Create a The Brute token, then attach it to a creature you control.';
          return 'Cast a copy of Brute Strength without paying its mana cost.';
        }
        case 'exilePermanentThreshold': {
          const thr = String(effect.threshold ?? 4);
          if (effect.subOp === 'creatureToughness')
            return `Exile target creature with toughness ${thr} or greater.`;
          if (effect.subOp === 'enchantmentMv')
            return `Exile target enchantment with mana value ${thr} or greater.`;
          return `Destroy target creature with mana value ${thr} or greater.`;
        }
        case 'creatureDealsPowerDamageToOpponentCreature':
          return 'Target creature you control deals damage equal to its power to target creature an opponent controls.';
        case 'targetPlayerCreatesToken': {
          const cStr = renderColors39c(effect.colors ?? ['U']);
          const kwStr = effect.keywords?.length ? ` with ${renderGrantableKeywords39c(effect.keywords)}` : '';
          return `Target player creates a ${String(effect.power ?? 6)}/${String(effect.toughness ?? 5)} ${cStr} Leviathan creature token${kwStr}.`;
        }
        case 'bounceOneOrTwoNonland':
          return "Return one or two target nonland permanents to their owners' hands.";
        case 'destroyNoncreatureArtifact':
          return 'Destroy target noncreature artifact.';
        case 'budgetedRepeatableModal':
          return `Choose any number of modes that total exactly ${String(effect.budget ?? 4)}. You may choose the same mode more than once.`;
        case 'repeatableUpToNModal':
          return `Choose up to ${numberWord(effect.amount ?? 4)}. You may choose the same mode more than once.`;
        case 'randomModalSpell': {
          if (effect.subOp === 'mysteriousConfluence') {
            return 'Choose a card at random from among the Confluences. Create a copy of that card and you may cast it without paying its mana cost.';
          }
          if (effect.subOp === 'archenemysCharm') {
            return 'Choose a scheme and set it into motion.';
          }
          if (effect.subOp === 'jundEmOut') {
            return 'Retrace. Choose one at random, create a copy of the chosen card, and you may cast it without paying its mana cost.';
          }
          if (effect.subOp === 'whosThatPraetor') {
            return "Choose one Praetor at random and create a token that's a copy of the chosen card.";
          }
          return 'Choose one of the listed modes at random.';
        }
        case 'chooseUpToTwoTypedGraveyardReturn':
          return 'Choose up to two target artifact, creature, enchantment, or land cards in your graveyard and return them to your hand.';
        case 'upkeepManaPactOrLose':
          return "At the beginning of your next upkeep, pay one mana of each of the chosen colors. If you don't, you lose the game.";
        case 'chooseNonbasicLandTypeCopyCreature':
          return `Choose a nonbasic land type. Each land you control of that type becomes a copy of target creature you control until end of turn and gains haste until end of turn.${effect.altManaCost ? ` Flashback ${formatManaCost(effect.altManaCost)}.` : ''}`;
        case 'chooseNonlegendaryCreatureNextEntryCopy':
          return `Choose target nonlegendary creature. The next time one or more creatures or planeswalkers enter this turn, they enter as copies of the chosen creature.${effect.altManaCost ? ` Foretell ${formatManaCost(effect.altManaCost)}.` : ''}`;
        case 'chooseCreatureTeamCounterAndKeyword':
          return 'Choose target creature. Put a +1/+1 counter on it and it gains lifelink until end of turn, or put a -1/-1 counter on it and it gains deathtouch until end of turn.';
        case 'chooseWordCreateBlankTokens':
          return "Choose a word that's four letters or longer and create a 2/2 colorless creature token for each matching nonland permanent you control and nonland card in your graveyard.";
        case 'chooseCreatureRollXDice':
          return 'Choose target creature and roll X six-sided dice. For each even result, put two -1/-1 counters on it; for each odd result, create a 1/2 blue Bird creature token with flying named Storm Crow.';
        case 'addendumAndSpreadCounterKind':
          return 'Addendum — If you cast this spell during your main phase, put a shield counter on a creature you control. Choose a kind of counter on a creature you control and put a counter of that kind on each other creature you control.';
        case 'chooseSpellOrAbilityRollD20RetargetCopy':
          return 'Choose target spell or ability with one or more targets and roll a d20 plus the greatest power among creatures you control to choose new targets and optionally copy it.';
        case 'demonstrateShocklandToken':
          return 'Demonstrate. Choose two basic land types and create the corresponding shockland token.';
        case 'marchOfBurgeoningLife':
          return 'Choose target creature with mana value less than X. Search your library for a creature card with the same name, put it onto the battlefield tapped, then shuffle.';
        case 'giftFishChooseAndFight':
          return 'Gift a tapped Fish. Choose target creature you control and target creature you don’t control; put a +1/+1 counter on yours if the gift was promised, then they fight.';
        case 'wintersChillCombatChoice':
          return 'Choose X target attacking creatures. For each, its controller may pay {1} to prevent its combat damage or {2} to save it; otherwise destroy it at end of combat.';
        case 'altCostExileColorProtection':
          return 'You may exile a white card from your hand rather than pay this spell’s mana cost. Choose a color. All creatures gain protection from the chosen color until end of turn.';
        case 'casualtyDamageAndLifeIfNoncombatDamaged':
          return `Casualty ${String(effect.casualtyPower ?? 1)}. Choose target creature or planeswalker. Deal 3 damage and gain 3 life if it was dealt noncombat damage this turn; otherwise deal 1 damage and gain 1 life.`;
        case 'chooseUpToTwoGyPermanentRollD20':
          return 'Choose up to two target permanent cards in your graveyard, roll a d20 plus their total mana value, return them to your hand, and on 15+ gain life equal to their total mana value.';
        case 'overloadCopyArtifactCreature':
          return `Choose target artifact creature you control and create a token copy of it.${effect.altManaCost ? ` Overload ${formatManaCost(effect.altManaCost)}.` : ''}`;
        case 'airbendOtherCreaturesAndSilenceNonHand':
          return "Choose up to one target creature, then airbend all other creatures. Until your next turn, opponents can't cast spells from anywhere other than their hands. Exile this spell.";
        case 'teamworkReanimateCreature':
          return `Teamwork ${String(effect.teamworkPower ?? 4)}. Return target creature card from your graveyard to the battlefield (mana value ${String(effect.threshold ?? 4)} or less unless teamwork was used).`;
        case 'escalatingTargetPlayersInvestigate':
          return 'Choose any number of target players and investigate X times, where X is the total number of creatures those players control.';
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: PARETO39C_HAND_TARGETS,
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // =========================================================================
  // 2. Modal & Choice Permanents, Triggers, Sagas & Planeswalker Loyalty
  // =========================================================================
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto39cModalPermanentAndTrigger'),
      mode: z.enum([
        // Modal creature/permanent/vehicle/DFC mode bodies & abilities
        'drMcCoyReturnNonDoctor',
        'drMcCoyDelayedReanimateWithCounter',
        'umaroRandomCombat',
        'binChickenFoodJunkEquiv',
        'binChickenAmassBirdsForFoods',
        'ravagerWurmDestroyNonManaLand',
        'sentinelReturnOwnedExiledAdventure',
        'sentinelBottomOpponentExiledAdventure',
        'glissaIncubateTwice',
        'glissaTransformAllIncubators',
        'glissaPhyrexiansFirstStrikeDeathtouch',
        'blizzardSpecterBouncePermanent',
        'gandalfCopyInstantOrSorcery',
        'gandalfPutSelfOnTopOfLibrary',
        'henrikaBackPump',
        'kirinExileCreatureCreateSpirit',
        'kirinExileNoncreaturePutCounter',
        'draconianGateBotAttraction',
        'avengersQuinjetPutHeroFromHand',
        'avengersQuinjetReturnHeroFromGy',
        'mindslaverGiveControl',
        'mindslaverChooseAnyNumberX',
        // Non-bulleted choice permanents & triggers
        'dauthiVoidwalkerReplacement',
        'dauthiVoidwalkerPlayVoidExiled',
        'wreckHunterPowerstones',
        'turncoatKunoichiExile',
        'sigardasVanguardDoubleStrike',
        'ravingDeadRandomOpponentAttack',
        'ravingDeadHalveLife',
        'clayChampionEntryAndEtbCounters',
        'captainRexNebulaVehicle',
        'captainNghathrodMillOnHorrorDamage',
        'captainNghathrodEndStepReanimate',
        'fearOfTheUnknownOutsideGame',
        'starAthleteAttackTribute',
        'rocketshipStickers',
        'togetherForeverSupportOrSave',
        'spikedPitTrapRollD20',
        'scryingGlassGuessHand',
        // Choice Sagas
        'sagaChapterAction',
        // Pure-loyalty Planeswalker abilities (exact Oracle render)
        'planeswalkerLoyaltyAction',
      ]),
      subOp: z
        .enum([
          'openAttraction',
          'destroyAttraction',
          'sneak',
          'blitz',
          'entryCounters',
          'etbCounters',
          'etbStickers',
          'attackChooseLetter',
          'support2',
          'delayedReturnOnDeath',
          // Sagas
          'innerLightI',
          'innerLightII',
          'innerLightIII',
          'cloneSagaII',
          'cloneSagaIII',
          'brothersWarI',
          'brothersWarII',
          'brothersWarIII',
          'bearsLittjaraI',
          'bearsLittjaraII',
          'bearsLittjaraIII',
          'worldWarHulkI',
          'worldWarHulkIII',
          'threeSeasonsII',
          'threeSeasonsIII',
          'dayOfDoctorI',
          'dayOfDoctorIV',
          'ascentOfWorthyI',
          'ascentOfWorthyIII',
          'medomaiProphecyII',
          'medomaiProphecyIII',
          'medomaiProphecyIV',
          'apprenticesFollyI',
          'apprenticesFollyIII',
          'blinkI',
          'blinkII',
          // Planeswalkers
          'jayaPlus1',
          'jayaMinus1',
          'jayaMinus2',
          'jayaMinus8',
          'elspethPlus1',
          'elspethMinus3',
          'elspethMinus7',
          'teferiPlus1',
          'teferiMinus2',
          'teferiMinus7',
          'tamiyoPlus1',
          'tamiyoMinus2',
          'tamiyoMinus7',
        ])
        .optional(),
      amount: z.int().min(0).max(20).optional(),
      altManaCost: ManaCostSchema.optional(),
      secondaryManaCost: ManaCostSchema.optional(),
      countFrom: z.literal('chosenX').optional(),
      target: TargetSpecSchema.optional(),
    }),
    render: (effect) => {
      switch (effect.mode) {
        case 'drMcCoyReturnNonDoctor':
          return 'Return target non-Doctor permanent card from your graveyard to your hand.';
        case 'drMcCoyDelayedReanimateWithCounter':
          return "Choose up to one other target creature. When it dies this turn, return that card to the battlefield under its owner's control with a +1/+1 counter on it at the beginning of the next end step.";
        case 'umaroRandomCombat':
          return 'Choose one at random: other creatures you control get +3/+0 and trample until end of turn, discard your hand and draw four cards, or deal 5 damage to any target.';
        case 'binChickenFoodJunkEquiv':
          return 'You may treat Food tokens as though they were Junk tokens and vice versa.';
        case 'binChickenAmassBirdsForFoods':
          return 'Amass Birds X, where X is the number of Foods you control.';
        case 'ravagerWurmDestroyNonManaLand':
          return "Destroy target land with an activated ability that isn't a mana ability.";
        case 'sentinelReturnOwnedExiledAdventure':
          return 'Return target card you own in exile that has an Adventure to your hand.';
        case 'sentinelBottomOpponentExiledAdventure':
          return "Put target card you don't own in exile that has an Adventure on the bottom of its owner's library.";
        case 'glissaIncubateTwice':
          return 'Incubate 2 twice.';
        case 'glissaTransformAllIncubators':
          return 'Transform all Incubator tokens you control.';
        case 'glissaPhyrexiansFirstStrikeDeathtouch':
          return 'Phyrexians you control gain first strike and deathtouch until end of turn.';
        case 'blizzardSpecterBouncePermanent':
          return "That player returns a permanent they control to its owner's hand.";
        case 'gandalfCopyInstantOrSorcery':
          return 'Copy target instant or sorcery spell you control. You may choose new targets for the copy.';
        case 'gandalfPutSelfOnTopOfLibrary':
          return "Put this creature on top of its owner's library.";
        case 'henrikaBackPump':
          return 'Each creature you control with flying, deathtouch, and/or lifelink gets +1/+0 until end of turn.';
        case 'kirinExileCreatureCreateSpirit':
          return 'Exile target creature card from a graveyard. When you do, create a 1/1 colorless Spirit creature token.';
        case 'kirinExileNoncreaturePutCounter':
          return 'Exile target noncreature card from a graveyard. When you do, put a +1/+1 counter on target creature you control.';
        case 'draconianGateBotAttraction':
          return effect.subOp === 'destroyAttraction' ? 'Destroy target Attraction.' : 'Open an Attraction.';
        case 'avengersQuinjetPutHeroFromHand':
          return 'You may put a Hero creature card from your hand onto the battlefield.';
        case 'avengersQuinjetReturnHeroFromGy':
          return 'Return target Hero creature card from your graveyard to your hand.';
        case 'mindslaverGiveControl':
          return 'Target opponent gains control of this artifact.';
        case 'mindslaverChooseAnyNumberX':
          return 'Choose any number: you lose X life, you discard X cards, or you sacrifice X permanents.';
        case 'dauthiVoidwalkerReplacement':
          return "If a card would be put into an opponent's graveyard from anywhere, instead exile it with a void counter on it.";
        case 'dauthiVoidwalkerPlayVoidExiled':
          return 'Choose an exiled card an opponent owns with a void counter on it. You may play it this turn without paying its mana cost.';
        case 'wreckHunterPowerstones':
          return "Choose target player. Create a tapped Powerstone token for each nonland card in that player's graveyard put there from the battlefield this turn.";
        case 'turncoatKunoichiExile':
          return `${effect.altManaCost ? `Sneak ${formatManaCost(effect.altManaCost)}. ` : ''}Choose target creature an opponent controls and exile it until this creature leaves the battlefield (or permanently if its sneak cost was paid).`;
        case 'sigardasVanguardDoubleStrike':
          return 'Choose any number of creatures with different powers. Those creatures gain double strike until end of turn.';
        case 'ravingDeadRandomOpponentAttack':
          return 'Choose an opponent at random. This creature attacks that player this combat if able.';
        case 'ravingDeadHalveLife':
          return 'That player loses half their life, rounded down.';
        case 'clayChampionEntryAndEtbCounters':
          return effect.subOp === 'entryCounters'
            ? `This creature enters with three +1/+1 counters on it for each ${effect.altManaCost ? formatManaCost(effect.altManaCost) : '{G}{G}'} spent to cast it.`
            : `Choose up to two other target creatures you control. Put a +1/+1 counter on each for each ${effect.secondaryManaCost ? formatManaCost(effect.secondaryManaCost) : '{W}{W}'} spent to cast this creature.`;
        case 'captainRexNebulaVehicle':
          return 'Choose target nonland permanent you control. Until end of turn, it becomes a Vehicle artifact with base power and toughness equal to its mana value, crew 2, and Crash Land.';
        case 'captainNghathrodMillOnHorrorDamage':
          return 'Whenever a Horror you control deals combat damage to a player, that player mills that many cards.';
        case 'captainNghathrodEndStepReanimate':
          return "Choose target artifact or creature card in an opponent's graveyard put there from their library this turn and put it onto the battlefield under your control.";
        case 'fearOfTheUnknownOutsideGame':
          return 'Choose a playtest card you own from outside the game, exile it, and you may cast it with mana of any type as long as it remains exiled.';
        case 'starAthleteAttackTribute':
          return `${effect.altManaCost ? `Blitz ${formatManaCost(effect.altManaCost)}. ` : ''}Choose up to one target nonland permanent. Its controller may sacrifice it; if they don’t, this creature deals ${String(effect.amount ?? 5)} damage to that player.`;
        case 'rocketshipStickers':
          return effect.subOp === 'etbStickers'
            ? 'You may put up to two name stickers on this Vehicle.'
            : 'Choose a letter. This Vehicle gets +1/+1 until end of turn for each name sticker on it that begins with the chosen letter.';
        case 'togetherForeverSupportOrSave':
          return effect.subOp === 'support2'
            ? 'Support 2.'
            : "Choose target creature with a counter on it. When it dies this turn, return it to its owner's hand.";
        case 'spikedPitTrapRollD20':
          return 'Choose target creature and roll a d20. Deal 5 damage to that creature; on 10–20, also create a Treasure token.';
        case 'scryingGlassGuessHand':
          return 'Choose a number greater than 0 and a color. Target opponent reveals their hand; if they reveal exactly that many cards of that color, draw a card.';
        case 'sagaChapterAction': {
          switch (effect.subOp) {
            case 'innerLightI':
              return 'Create a 1/1 white Human creature token.';
            case 'innerLightII':
              return 'Scry 2, then draw a card.';
            case 'innerLightIII':
              return 'Creatures you control gain vigilance and get +2/+2 until end of turn.';
            case 'cloneSagaII':
              return 'Put a +1/+1 counter on target creature you control.';
            case 'cloneSagaIII':
              return "Create a token that's a copy of target creature you control.";
            case 'brothersWarI':
              return 'Create two tapped Powerstone tokens.';
            case 'brothersWarII':
              return 'Create two tapped Powerstone tokens.';
            case 'brothersWarIII':
              return 'Choose target player. This Saga deals damage to that player equal to the number of artifacts you control.';
            case 'bearsLittjaraI':
              return 'Create a 2/2 blue Shapeshifter creature token with changeling.';
            case 'bearsLittjaraII':
              return 'Any number of target Shapeshifters you control have base power and toughness 4/4.';
            case 'bearsLittjaraIII':
              return "Choose up to one target creature you control with power 4 or greater. It fights up to one target creature you don't control.";
            case 'worldWarHulkI':
              return 'Create a 4/4 green Beast creature token.';
            case 'worldWarHulkIII':
              return 'Creatures you control get +3/+3 and gain trample until end of turn.';
            case 'threeSeasonsII':
              return 'Return up to two target snow permanent cards from your graveyard to your hand.';
            case 'threeSeasonsIII':
              return 'Choose two target permanents you control and two target permanents an opponent controls. Exchange control of them.';
            case 'dayOfDoctorI':
              return 'Exile cards from the top of your library until you exile a Doctor card. Put that card into your hand and the rest on the bottom in a random order.';
            case 'dayOfDoctorIV':
              return 'Exile all nonland permanents an opponent controls.';
            case 'ascentOfWorthyI':
              return 'Choose up to one target creature you control. Until your next turn, all damage that would be dealt to you is dealt to that creature instead, and it gains indestructible.';
            case 'ascentOfWorthyIII':
              return 'Return target creature card from your graveyard to the battlefield with a flying counter on it.';
            case 'medomaiProphecyII':
              return 'Choose a card name.';
            case 'medomaiProphecyIII':
              return 'When you cast a spell with the chosen name for the first time this turn, draw two cards.';
            case 'medomaiProphecyIV':
              return "Look at the top card of each player's library.";
            case 'apprenticesFollyI':
              return "Choose target nontoken creature you control that doesn't have the same name as a token you control. Create a token that's a copy of it, except it isn't legendary, is a Reflection in addition to its other types, and has haste.";
            case 'apprenticesFollyIII':
              return 'Sacrifice all Reflection tokens you control.';
            case 'blinkI':
              return 'Investigate.';
            case 'blinkII':
            default:
              return "Exile target nonland permanent, then return it to the battlefield under its owner's control.";
          }
        }
        case 'planeswalkerLoyaltyAction': {
          switch (effect.subOp) {
            case 'jayaPlus1':
              return 'Create a 1/1 red Monk creature token with prowess.';
            case 'jayaMinus1':
              return 'Exile the top two cards of your library. Choose one of them. You may play that card this turn.';
            case 'jayaMinus2':
              return 'Choose target creature an opponent controls. Whenever you attack this turn, Jaya deals damage equal to the number of attacking creatures to that creature.';
            case 'jayaMinus8':
              return 'You get an emblem with "Whenever you cast a red instant or sorcery spell, copy it twice. You may choose new targets for the copies."';
            case 'elspethPlus1':
              return 'Choose up to one target creature. Put a +1/+1 counter and a counter from among flying, first strike, lifelink, or vigilance on it.';
            case 'elspethMinus3':
              return 'Look at the top seven cards of your library. You may put a permanent card with mana value 3 or less from among them onto the battlefield with a shield counter on it. Put the rest on the bottom of your library in a random order.';
            case 'elspethMinus7':
              return 'Create five 3/3 white Angel creature tokens with flying.';
            case 'teferiPlus1':
              return "Choose up to one target artifact, up to one target creature, and up to one target land. Untap the chosen permanents you control. Tap the chosen permanents you don't control. You gain 2 life.";
            case 'teferiMinus2':
              return 'Look at the top three cards of your library. Put one of them into your hand and the rest on the bottom of your library in any order.';
            case 'teferiMinus7':
              return 'You get an emblem with "Untap all permanents you control during each opponent\'s untap step" and "You draw a card during each opponent\'s draw step."';
            case 'tamiyoPlus1':
              return 'Choose up to two target creatures. Until your next turn, whenever either of those creatures deals combat damage, you draw a card.';
            case 'tamiyoMinus2':
              return "Tap up to two target nonland permanents. They don't untap during their controller's next untap step.";
            case 'tamiyoMinus7':
              return 'Draw three cards. You get an emblem with "You may cast spells from your hand without paying their mana costs."';
            default:
              return 'Draw a card.';
          }
        }
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: PARETO39C_HAND_TARGETS,
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // =========================================================================
  // 3. Equipment Actions, Triggers & Granted Activations (CR 301.5 / 702.6)
  // =========================================================================
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto39cEquipmentAction'),
      mode: z.enum([
        // ETB & attachment setup
        'jobSelectHeroAttach',
        'forSegoviaSquidAttach',
        'cloakTopAndAttach',
        'etbAttachToTargetCreature',
        'giftFishAndAttachIfPromised',
        'attachIfCastFromGraveyard',
        'enterAsCopyOfEquipment',
        'searchNamedCardToHand',
        'imprintInstantFromHand',
        'putAbilityStickerX',
        'chooseTwoSwordTriggers',
        'unclaimedBattleAxeEtb',
        // Attack / combat / untap / upkeep / cast triggers
        'getEnergyOnAttack',
        'equippedExploresOnAttack',
        'sacSelfDestroyOpponentCreatureOnAttack',
        'mobilizeXHostPower',
        'myriadTokenCopies',
        'blueMageExileCopyCastInstantSorcery',
        'mentorAndShieldCounter',
        'swordFireIceWarPeaceCombatDamage',
        'kusariGamaSplashBlockerDamage',
        'tinfoilHelmConspiracyDraw',
        'spellbinderCastImprintedCopy',
        'sortOfSwordCombatDamage',
        'nazgulBattleMaceAnnihilatorReanimate',
        'fishingPoleUntapRemoveBaitCreateFish',
        'astrologianPlanisphereCounterTrigger',
        'assaultSuitOpponentUpkeepControl',
        // Activated abilities (Equipment or granted host)
        'plasmaCasterFlipExileOrDamage',
        'karlovForecastCostReduction',
        'fishingPoleAddBaitCounter',
        'rakdosRiteknifeAddBloodCounter',
        'rakdosRiteknifeSacrificeEdict',
        'umbralMantleUntapPump',
        'swashbucklerWhipTapOrDiscover',
        'returnSelfToOwnerHand',
        'equipmentSwapFromHand',
        'hankyuAimCounterOrFire',
        'ironManAnimateArtifactCount',
        'kusariGamaFirebreathing',
        'surestrikeTridentUnattachDamage',
        'shurikenUnattachDamageAndDonate',
        'pathwayArrowsDamageTapColorless',
        'swordOfParunsTapOrUntapHost',
      ]),
      subOp: z.enum(['tapArtifactOrCreature', 'discover10', 'addAim', 'fireAim']).optional(),
      amount: z.int().min(0).max(20).optional(),
      altManaCost: ManaCostSchema.optional(),
      countFrom: z.literal('chosenX').optional(),
      target: TargetSpecSchema.optional(),
    }),
    render: (effect) => {
      switch (effect.mode) {
        case 'jobSelectHeroAttach':
          return 'Job select (Create a 1/1 colorless Hero creature token, then attach this Equipment to it.)';
        case 'forSegoviaSquidAttach':
          return 'For Segovia! (Create a -1/-1 blue Squid creature token, then attach this Equipment to it.)';
        case 'cloakTopAndAttach':
          return 'Cloak the top card of your library, then attach this Equipment to it.';
        case 'etbAttachToTargetCreature':
          return 'Attach this Equipment to target creature you control.';
        case 'giftFishAndAttachIfPromised':
          return 'Gift a tapped Fish. If the gift was promised, attach this Equipment to target creature you control.';
        case 'attachIfCastFromGraveyard':
          return `If this Equipment was cast from your graveyard, attach it to target creature you control.${effect.altManaCost ? ` Mayhem ${formatManaCost(effect.altManaCost)}.` : ''}`;
        case 'enterAsCopyOfEquipment':
          return 'You may have this Equipment enter as a copy of any Equipment on the battlefield.';
        case 'searchNamedCardToHand':
          return 'You may search your library and/or graveyard for a card named Eivor, Battle-Ready, reveal it, and put it into your hand. If you search your library this way, shuffle.';
        case 'imprintInstantFromHand':
          return 'Imprint — You may exile an instant card from your hand.';
        case 'putAbilityStickerX':
          return "You may put an ability sticker with ticket cost X or less on this Equipment without paying that sticker's ticket cost.";
        case 'chooseTwoSwordTriggers':
          return 'Choose two Sword combat damage triggers at random for this Equipment.';
        case 'unclaimedBattleAxeEtb':
          return 'Choose Mirran (For Mirrodin!) or Phyrexian (Living Weapon) and create the corresponding token attached to this Equipment.';
        case 'getEnergyOnAttack':
          return `You get ${'{E}'.repeat(effect.amount ?? 2)}.`;
        case 'equippedExploresOnAttack':
          return 'Equipped creature explores.';
        case 'sacSelfDestroyOpponentCreatureOnAttack':
          return 'Sacrifice this Equipment and destroy target creature an opponent controls.';
        case 'mobilizeXHostPower':
          return 'Mobilize X, where X is equipped creature’s power (create X tapped and attacking 1/1 red Warrior tokens; sacrifice them at the next end step).';
        case 'myriadTokenCopies':
          return 'Myriad (create tapped and attacking token copies of equipped creature for each other opponent; exile them at end of combat).';
        case 'blueMageExileCopyCastInstantSorcery':
          return "Exile up to one target instant or sorcery card from defending player's graveyard, copy it, and you may cast the copy by paying {3}.";
        case 'mentorAndShieldCounter':
          return 'Mentor target attacking creature with lesser power and put a shield counter on it.';
        case 'swordFireIceWarPeaceCombatDamage':
          return 'This Equipment deals 2 damage to any target and you draw a card, then deals damage to defending player equal to their hand size and you gain 1 life per card in your hand.';
        case 'kusariGamaSplashBlockerDamage':
          return 'This Equipment deals damage equal to the damage dealt to the blocking creature to each other creature defending player controls.';
        case 'tinfoilHelmConspiracyDraw':
          return 'Whenever equipped creature deals damage to a player with a conspiracy in their command zone, draw a card.';
        case 'spellbinderCastImprintedCopy':
          return 'You may copy the imprinted card and cast the copy without paying its mana cost.';
        case 'sortOfSwordCombatDamage':
          return 'Trigger each of the two chosen Sword combat damage abilities.';
        case 'nazgulBattleMaceAnnihilatorReanimate':
          return 'Equipped creature has annihilator 1 and steals sacrificed nontoken permanents unless their controller pays 3 life.';
        case 'fishingPoleUntapRemoveBaitCreateFish':
          return 'Remove a bait counter from this Equipment. If you do, create a 1/1 blue Fish creature token.';
        case 'astrologianPlanisphereCounterTrigger':
          return 'Whenever you cast a noncreature spell or draw your third card each turn, put a +1/+1 counter on equipped creature.';
        case 'assaultSuitOpponentUpkeepControl':
          return "At the beginning of each opponent's upkeep, you may have that player gain control of equipped creature until end of turn and untap it.";
        case 'plasmaCasterFlipExileOrDamage':
          return 'Choose target creature blocking equipped creature and flip a coin. If you win, exile it; otherwise this Equipment deals 1 damage to it.';
        case 'karlovForecastCostReduction':
          return 'Forecast — Reduce the cost of future spells with this name by {1}.';
        case 'fishingPoleAddBaitCounter':
          return 'Put a bait counter on this Equipment.';
        case 'rakdosRiteknifeAddBloodCounter':
          return 'Sacrifice a creature and put a blood counter on this Equipment.';
        case 'rakdosRiteknifeSacrificeEdict':
          return 'Target player sacrifices a permanent of their choice for each blood counter on this Equipment.';
        case 'umbralMantleUntapPump':
          return 'Untap equipped creature; it gets +2/+2 until end of turn.';
        case 'swashbucklerWhipTapOrDiscover':
          return effect.subOp === 'discover10' ? 'Discover 10.' : 'Tap target artifact or creature.';
        case 'returnSelfToOwnerHand':
          return "Return this Equipment to its owner's hand.";
        case 'equipmentSwapFromHand':
          return 'Exchange this Equipment with an Equipment card in your hand and attach the new Equipment to the same creature.';
        case 'hankyuAimCounterOrFire':
          return effect.subOp === 'fireAim'
            ? 'Remove all aim counters from this Equipment and deal that much damage to any target.'
            : 'Put an aim counter on this Equipment.';
        case 'ironManAnimateArtifactCount':
          return 'If this Equipment isn’t a creature, it becomes a 0/0 Construct Hero artifact creature with flying and +1/+1 for each artifact you control until end of turn.';
        case 'kusariGamaFirebreathing':
          return 'Equipped creature gets +1/+0 until end of turn.';
        case 'surestrikeTridentUnattachDamage':
          return 'Unattach this Equipment; equipped creature deals damage equal to its power to target player or planeswalker.';
        case 'shurikenUnattachDamageAndDonate':
          return 'Unattach this Equipment; deal 2 damage to target creature, and its controller gains control of this Equipment unless it was unattached from a Ninja.';
        case 'pathwayArrowsDamageTapColorless':
          return 'Equipped creature deals 1 damage to target creature. If a colorless creature is dealt damage this way, tap it.';
        case 'swordOfParunsTapOrUntapHost':
          return 'You may tap or untap equipped creature.';
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: PARETO39C_HAND_TARGETS,
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // =========================================================================
  // 4. Equipment Static / Continuous / Replacement Rules (CR 301.5 / 604 / 613)
  // =========================================================================
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto39cEquipmentStaticRule'),
      mode: z.enum([
        'swordOfParunsTappedUntappedLord',
        'assaultSuitCantAttackOwnerOrSac',
        'avacynsCollarShackleLock',
        'wizardsStaffTriggerDoubler',
        'mirrormindCrownFirstTokenCopy',
        'summoningMateriaTopLibraryCast',
        'multiclassBaldricPartyBonuses',
        'partnerEquipmentBonus',
        'spyKitAllNonlegendaryNames',
        'dancersChakramsCommanderLord',
        'tinfoilHelmMultiSubtypeProtection',
        'sanctuaryBladeChosenColorProtection',
        'psychicPaperChosenNameAndType',
        'glowcapLanternLookTop',
        'opalineBracersSunburst',
        'pinCollectionAbilityStickers',
        'blightSickleWither',
        'aegisOfLegionMentor',
      ]),
      partnerKind: z.enum(['bridesGown', 'groomsFinery']).optional(),
      amount: z.int().min(0).max(20).optional(),
    }),
    render: (effect) => {
      switch (effect.mode) {
        case 'swordOfParunsTappedUntappedLord':
          return 'As long as equipped creature is tapped, tapped creatures you control get +2/+0. As long as it is untapped, untapped creatures you control get +0/+2.';
        case 'assaultSuitCantAttackOwnerOrSac':
          return "Equipped creature can't attack you or planeswalkers you control and can't be sacrificed.";
        case 'avacynsCollarShackleLock':
          return "Equipped creature can't attack, block, or transform, and its activated abilities can't be activated.";
        case 'wizardsStaffTriggerDoubler':
          return 'If a triggered ability of equipped creature triggers, that ability triggers an additional time. Equip Wizard {1}.';
        case 'mirrormindCrownFirstTokenCopy':
          return 'As long as this Equipment is attached to a creature, the first time you would create one or more tokens each turn, you may instead create that many token copies of equipped creature.';
        case 'summoningMateriaTopLibraryCast':
          return 'You may look at the top card of your library any time. As long as this Equipment is attached to a creature, you may cast creature spells from the top of your library.';
        case 'multiclassBaldricPartyBonuses':
          return 'Equipped creature gains lifelink/deathtouch/haste/flying for your party classes, and damage to it is prevented with a full party.';
        case 'partnerEquipmentBonus':
          return effect.partnerKind === 'groomsFinery'
            ? "Equipped creature gets an additional +0/+2 and has deathtouch as long as Bride's Gown is attached to a creature you control."
            : "Equipped creature gets an additional +0/+2 and has first strike as long as Groom's Finery is attached to a creature you control.";
        case 'spyKitAllNonlegendaryNames':
          return 'Equipped creature has all names of nonlegendary creature cards in addition to its name.';
        case 'dancersChakramsCommanderLord':
          return 'Equipped creature grants other commanders you control +2/+2 and lifelink.';
        case 'tinfoilHelmMultiSubtypeProtection':
          return 'Equipped creature has protection from Aliens, Birds, Eldrazi, Lizards, Mutants, Robots, Yetis, and hybrid mana.';
        case 'sanctuaryBladeChosenColorProtection':
          return 'As this Equipment becomes attached to a creature, choose a color. Equipped creature has protection from the last chosen color.';
        case 'psychicPaperChosenNameAndType':
          return 'As this Equipment becomes attached to a creature, choose a creature card name and a creature type for equipped creature.';
        case 'glowcapLanternLookTop':
          return 'Equipped creature lets you look at the top card of your library any time.';
        case 'opalineBracersSunburst':
          return 'Sunburst (enters with a charge counter for each color of mana spent to cast it).';
        case 'pinCollectionAbilityStickers':
          return 'Equipped creature has all abilities of ability stickers on this Equipment.';
        case 'blightSickleWither':
          return 'Equipped creature has wither.';
        case 'aegisOfLegionMentor':
          return 'Equipped creature has mentor.';
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['noTarget', 'selfPermanent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
