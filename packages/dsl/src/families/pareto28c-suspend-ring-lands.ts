/**
 * Pareto 28C — Dedicated effect family for:
 * 1. The Ring tempts you (CR 701.52) and Ring-bearer payoffs
 * 2. Absent mana cost / Suspend 0-cost spells (CR 118.6, 702.62) & Asmoranomardicadaistinaculdacar
 * 3. Discover (CR 701.55) and high-Pareto utility & tapped lands
 */
import { z } from 'zod';
import { CounterKindSchema, counterName, counterPhrase } from '../counters';
import { TargetSpecSchema } from '../targets';
import { joinWithAnd, joinWithOr, numberWord } from '../text-util';
import { COLOR_WORDS, ColorSchema, KEYWORD_PRINT_NAMES, KeywordSchema, ManaColorSchema } from '../vocabulary';
import { defineEffectKind } from './family';

const noParams = () => [];

function renderManaChoice(produces: readonly z.infer<typeof ManaColorSchema>[]): string {
  return produces.map((c) => `{${c}}`).join(' or ');
}

export const pareto28cSuspendRingLandsFamily = [
  // === 1. The Ring tempts you (CR 701.52) ===
  defineEffectKind({
    /** CR 701.52a: The Ring tempts you. */
    schema: z.strictObject({
      kind: z.literal('ringTemptsYou'),
      leadThen: z.literal(true).optional(),
    }),
    render: (effect) => (effect.leadThen === true ? 'Then the Ring tempts you.' : 'The Ring tempts you.'),
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** One Ring to Rule Them All (Chapter I): The Ring tempts you, then each player mills cards equal to your Ring-bearer's power. */
    schema: z.strictObject({
      kind: z.literal('ringTemptsYouThenEachPlayerMillsRingBearerPower'),
    }),
    render: () => "The Ring tempts you, then each player mills cards equal to your Ring-bearer's power.",
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** The Ring Goes South: reveal from top until X lands (X = legendary creatures you control), put onto battlefield tapped, rest bottom random. */
    schema: z.strictObject({
      kind: z.literal('revealLandsPerLegendaryOntoBattlefieldTapped'),
    }),
    render: () =>
      'Then reveal cards from the top of your library until you reveal X land cards, where X is the number of legendary creatures you control. Put those land cards onto the battlefield tapped and the rest on the bottom of your library in a random order.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Sméagol, Helpful Guide: target opponent reveals until land, put onto battlefield tapped under your control, rest to their graveyard. */
    schema: z.strictObject({
      kind: z.literal('opponentRevealsUntilLandOntoYourBattlefieldTapped'),
      target: TargetSpecSchema,
    }),
    render: () =>
      'Target opponent reveals cards from the top of their library until they reveal a land card. Put that card onto the battlefield tapped under your control and the rest into their graveyard.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetOpponent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Glorious Gale: Counter target creature spell. If it was a legendary spell, the Ring tempts you. */
    schema: z.strictObject({
      kind: z.literal('counterSpellAndIfLegendaryRingTemptsYou'),
    }),
    render: () => 'Counter target creature spell. If it was a legendary spell, the Ring tempts you.',
    rules: {
      generatableTargets: [],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Breaking of the Fellowship: Target creature an opponent controls deals damage equal to its power to another target creature that player controls. */
    schema: z.strictObject({
      kind: z.literal('targetOpponentCreatureDealsPowerDamageToAnother'),
      target: TargetSpecSchema,
    }),
    render: () =>
      'Target creature an opponent controls deals damage equal to its power to another target creature that player controls.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreatureOpponentControls'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Ringsight: Search your library for a card that shares a color with a legendary creature you control, reveal it, put it into your hand, then shuffle. */
    schema: z.strictObject({
      kind: z.literal('searchLibraryCardSharingColorWithLegendaryCreature'),
    }),
    render: () =>
      'Search your library for a card that shares a color with a legendary creature you control, reveal it, put it into your hand, then shuffle.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Frodo, Adventurous Hobbit: Then if this creature is your Ring-bearer and the Ring has tempted you N or more times this game, draw a card. */
    schema: z.strictObject({
      kind: z.literal('ifSelfIsRingBearerAndTemptedAtLeastDraw'),
      count: z.int().min(1).max(10),
    }),
    render: (effect) =>
      `Then if this creature is your Ring-bearer and the Ring has tempted you ${numberWord(effect.count)} or more times this game, draw a card.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // === 2. Absent Mana Cost / Suspend 0-cost & Asmoranomardicadaistinaculdacar ===
  defineEffectKind({
    /** Wheel of Fate / Wheel of Fortune: Each player discards their hand, then draws N cards. */
    schema: z.strictObject({
      kind: z.literal('eachPlayerDiscardsHandDrawsFixed'),
      count: z.int().min(1).max(10),
    }),
    render: (effect) => `Each player discards their hand, then draws ${numberWord(effect.count)} cards.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Living End: Each player exiles all creature cards from their graveyard, sacrifices all creatures they control, then puts all exiled cards onto the battlefield. */
    schema: z.strictObject({
      kind: z.literal('livingEndSwapGraveyardAndBattlefieldCreatures'),
    }),
    render: () =>
      'Each player exiles all creature cards from their graveyard, then sacrifices all creatures they control, then puts all cards they exiled this way onto the battlefield.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Inevitable Betrayal: Search target opponent's library for a creature card and put it onto the battlefield under your control, then shuffle. */
    schema: z.strictObject({
      kind: z.literal('searchOpponentLibraryCreatureOntoYourBattlefield'),
      target: TargetSpecSchema,
    }),
    render: () =>
      "Search target opponent's library for a creature card and put that card onto the battlefield under your control. Then that player shuffles.",
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetOpponent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Restore Balance: Each player equalizes lands, creatures, and cards in hand to the minimum among players. */
    schema: z.strictObject({
      kind: z.literal('restoreBalanceEqualizeResources'),
    }),
    render: () =>
      'Each player chooses a number of lands they control equal to the number of lands controlled by the player who controls the fewest, then sacrifices the rest. Players sacrifice creatures and discard cards the same way.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Gaea's Will: Until end of turn, you may play lands and cast spells from your graveyard. Optionally exile cards going to your graveyard this turn. */
    schema: z.strictObject({
      kind: z.literal('playLandsAndCastSpellsFromGraveyardUntilEot'),
      exileToGraveyardThisTurn: z.literal(true).optional(),
    }),
    render: (effect) =>
      effect.exileToGraveyardThisTurn === true
        ? 'Until end of turn, you may play lands and cast spells from your graveyard. If a card would be put into your graveyard from anywhere this turn, exile that card instead.'
        : 'Until end of turn, you may play lands and cast spells from your graveyard.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Glimpse of Tomorrow: Shuffle all permanents you own into your library, reveal that many cards, put non-Aura permanents then Auras onto battlefield, rest bottom random. */
    schema: z.strictObject({
      kind: z.literal('shuffleOwnedPermanentsRevealPutOntoBattlefield'),
    }),
    render: () =>
      'Shuffle all permanents you own into your library, then reveal that many cards from the top of your library. Put all non-Aura permanent cards revealed this way onto the battlefield, then do the same for Aura cards, then put the rest on the bottom of your library in a random order.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Hypergenesis: Starting with you, each player may put an artifact, creature, enchantment, or land card from hand onto battlefield; repeat until no one does. */
    schema: z.strictObject({
      kind: z.literal('repeatEachPlayerMayPutPermanentFromHand'),
    }),
    render: () =>
      'Starting with you, each player may put an artifact, creature, enchantment, or land card from their hand onto the battlefield. Repeat this process until no one puts a card onto the battlefield.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Asmoranomardicadaistinaculdacar: Target creature deals N damage to itself. */
    schema: z.strictObject({
      kind: z.literal('targetCreatureDealsDamageToItself'),
      target: TargetSpecSchema,
      amount: z.int().min(1).max(20),
    }),
    render: (effect) => `Target creature deals ${String(effect.amount)} damage to itself.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'damage' },
  }),

  // === 3. Discover (CR 701.55) & High-Pareto Land Effects ===
  defineEffectKind({
    /** CR 701.55: Discover N (Hidden Nursery, Hidden Cataract, Hidden Volcano, Hidden Necropolis, Hidden Courtyard). */
    schema: z.strictObject({
      kind: z.literal('discover'),
      value: z.int().min(1).max(15),
      printedReminder: z.literal(true).optional(),
    }),
    render: (effect) => {
      const base = `Discover ${String(effect.value)}.`;
      if (effect.printedReminder !== true) return base;
      return `${base} (Exile cards from the top of your library until you exile a nonland card with mana value ${String(effect.value)} or less. Cast it without paying its mana cost or put it into your hand. Put the rest on the bottom in a random order.)`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Urban Retreat / Talon Gates of Madara: Put this card from your hand onto the battlefield. */
    schema: z.strictObject({
      kind: z.literal('putSelfFromHandOntoBattlefield'),
    }),
    render: () => 'Put this card from your hand onto the battlefield.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Talon Gates of Madara: Up to one target creature phases out (CR 702.26). */
    schema: z.strictObject({
      kind: z.literal('phaseOutUpToOneTargetCreature'),
      target: TargetSpecSchema,
    }),
    render: () => 'Up to one target creature phases out.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: noParams,
    },
    listings: { targetCount: true },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Novijen, Heart of Progress & Oakhollow Village: Put counter(s) on each creature (optionally matching subtypes you control) that entered this turn. */
    schema: z.strictObject({
      kind: z.literal('putCounterOnEachCreatureEnteredThisTurn'),
      counter: CounterKindSchema,
      count: z.int().min(1).max(5),
      subtypes: z.array(z.string().min(1).max(40)).min(1).max(6).optional(),
    }),
    render: (effect) => {
      const phrase = counterPhrase(effect.counter, effect.count);
      if (effect.subtypes !== undefined && effect.subtypes.length > 0) {
        return `Put ${phrase} on each ${joinWithOr(effect.subtypes)} you control that entered the battlefield this turn.`;
      }
      return `Put ${phrase} on each creature that entered this turn.`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Ruins of Oran-Rief, Drannith Ruins, Forge of Heroes: Put counter(s) on target filtered creature/commander that entered this turn. */
    schema: z.strictObject({
      kind: z.literal('putCounterOnTargetCreatureEnteredThisTurn'),
      target: TargetSpecSchema,
      counter: CounterKindSchema,
      count: z.int().min(1).max(5),
      filter: z.enum(['colorless', 'nonHuman', 'commander']),
    }),
    render: (effect) => {
      if (effect.filter === 'commander') {
        return "Choose target commander that entered this turn. Put a +1/+1 counter on it if it's a creature and a loyalty counter on it if it's a planeswalker.";
      }
      const adj = effect.filter === 'colorless' ? 'colorless creature' : 'non-Human creature';
      return `Put ${counterPhrase(effect.counter, effect.count)} on target ${adj} that entered this turn.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature', 'targetPermanent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Arcane Lighthouse & Detection Tower: Opponents' creatures lose hexproof/shroud until end of turn. */
    schema: z.strictObject({
      kind: z.literal('opponentsCreaturesLoseHexproofAndShroudUntilEot'),
      includeOpponents: z.literal(true).optional(),
      hexproofOnly: z.literal(true).optional(),
    }),
    render: (effect) =>
      effect.hexproofOnly === true && effect.includeOpponents === true
        ? "Until end of turn, your opponents and creatures your opponents control with hexproof can be the targets of spells and abilities you control as though they didn't have hexproof."
        : "Until end of turn, creatures your opponents control lose hexproof and shroud and can't have hexproof or shroud.",
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Tyrite Sanctum: Target legendary creature becomes a God in addition to its other types. Put a +1/+1 counter on it. */
    schema: z.strictObject({
      kind: z.literal('targetLegendaryBecomesGodAndGetsCounter'),
      target: TargetSpecSchema,
    }),
    render: () =>
      'Target legendary creature becomes a God in addition to its other types. Put a +1/+1 counter on it.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Volatile Fault & Boseiju, Who Endures: Destroy target opponent nonbasic land (or artifact/enchantment), opponent searches basic land onto battlefield, optionally create Treasure. */
    schema: z.strictObject({
      kind: z.literal('destroyOpponentPermanentMaySearchBasicLand'),
      target: TargetSpecSchema,
      allowArtifactEnchantment: z.literal(true).optional(),
      basicLandType: z.literal(true).optional(),
      createTreasure: z.literal(true).optional(),
    }),
    render: (effect) => {
      const targetText =
        effect.allowArtifactEnchantment === true
          ? 'target artifact, enchantment, or nonbasic land an opponent controls'
          : 'target nonbasic land an opponent controls';
      const searchText =
        effect.basicLandType === true ? 'a land card with a basic land type' : 'a basic land card';
      const treasure = effect.createTreasure === true ? ' You create a Treasure token.' : '';
      return `Destroy ${targetText}. That player may search their library for ${searchText}, put it onto the battlefield, then shuffle.${treasure}`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPermanent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'destroy' },
  }),

  defineEffectKind({
    /** Command Beacon: Put your commander into your hand from the command zone. */
    schema: z.strictObject({
      kind: z.literal('putCommanderFromCommandZoneIntoHand'),
    }),
    render: () => 'Put your commander into your hand from the command zone.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Winding Canyons: You may cast creature spells this turn as though they had flash. */
    schema: z.strictObject({
      kind: z.literal('mayCastCreatureSpellsWithFlashThisTurn'),
    }),
    render: () => 'You may cast creature spells this turn as though they had flash.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Roadside Reliquary: Draw a card if you control an artifact. Draw a card if you control an enchantment. */
    schema: z.strictObject({
      kind: z.literal('drawCardIfArtifactAndIfEnchantment'),
    }),
    render: () => 'Draw a card if you control an artifact. Draw a card if you control an enchantment.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Shifting Woodland: This land becomes a copy of target permanent card in your graveyard until end of turn. */
    schema: z.strictObject({
      kind: z.literal('becomeCopyOfGraveyardPermanentUntilEot'),
      target: TargetSpecSchema,
    }),
    render: () => 'This land becomes a copy of target permanent card in your graveyard until end of turn.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCardInYourGraveyard'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Drownyard Temple: Return this card from your graveyard to the battlefield tapped. */
    schema: z.strictObject({
      kind: z.literal('returnSelfFromGraveyardToBattlefieldTapped'),
    }),
    render: () => 'Return this card from your graveyard to the battlefield tapped.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Tarnation Vista: For each color among monocolored permanents you control, add one mana of that color. */
    schema: z.strictObject({
      kind: z.literal('addManaForEachMonocoloredPermanentColor'),
    }),
    render: () => 'For each color among monocolored permanents you control, add one mana of that color.',
    rules: { generatableTargets: [], checkParams: noParams },
    listings: { mana: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'mana' },
  }),

  defineEffectKind({
    /** Gond Gate, Plaza of Harmony, Cactus Preserve, Horizon of Progress: Add one mana of any color/type that a Gate/land you control could produce. */
    schema: z.strictObject({
      kind: z.literal('addManaAnyTypeControlledSubtypeCouldProduce'),
      sourceScope: z.enum(['land', 'gate']),
      anyColorOnly: z.literal(true).optional(),
    }),
    render: (effect) => {
      const kindWord = effect.anyColorOnly === true ? 'color' : 'type';
      const permWord = effect.sourceScope === 'gate' ? 'Gate' : 'land';
      return `Add one mana of any ${kindWord} that a ${permWord} you control could produce.`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    listings: { mana: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'mana' },
  }),

  defineEffectKind({
    /** Meteor Crater & Plaza of Heroes: Add one mana of any color among (legendary) permanents you control. */
    schema: z.strictObject({
      kind: z.literal('addManaColorOfControlledPermanent'),
      legendaryOnly: z.literal(true).optional(),
    }),
    render: (effect) =>
      effect.legendaryOnly === true
        ? 'Add one mana of any color among legendary permanents you control.'
        : 'Choose a color of a permanent you control. Add one mana of that color.',
    rules: { generatableTargets: [], checkParams: noParams },
    listings: { mana: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'mana' },
  }),

  defineEffectKind({
    /** Springjack Pasture: Add X mana of any one color. You gain X life. */
    schema: z.strictObject({
      kind: z.literal('addManaAndGainLifeForX'),
    }),
    render: () => 'Add X mana of any one color. You gain X life.',
    rules: { generatableTargets: [], checkParams: noParams },
    listings: { mana: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'mana' },
  }),

  defineEffectKind({
    /** Undiscovered Paradise: Add one mana of any color. During your next untap step, return this land to its owner's hand. */
    schema: z.strictObject({
      kind: z.literal('addManaAndReturnSelfNextUntap'),
    }),
    render: () =>
      "Add one mana of any color. During your next untap step, as you untap your permanents, return this land to its owner's hand.",
    rules: { generatableTargets: [], checkParams: noParams },
    listings: { mana: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'mana' },
  }),

  defineEffectKind({
    /** Grove of the Burnwillows: Add {R} or {G}. Each opponent gains 1 life. */
    schema: z.strictObject({
      kind: z.literal('addManaAndEachOpponentGainsLife'),
      produces: z.array(ManaColorSchema).min(1).max(5),
      life: z.int().min(1).max(5),
    }),
    render: (effect) =>
      `Add ${renderManaChoice(effect.produces)}. Each opponent gains ${String(effect.life)} life.`,
    rules: { generatableTargets: [], checkParams: noParams },
    listings: { mana: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'mana' },
  }),

  defineEffectKind({
    /** Eumidian Hatchery / Trenzalore Clocktower: Add mana and put a counter on this land. */
    schema: z.strictObject({
      kind: z.literal('addManaAndPutCounterOnSelf'),
      produces: z.array(ManaColorSchema).min(1).max(5),
      counter: CounterKindSchema,
    }),
    render: (effect) =>
      `Add ${renderManaChoice(effect.produces)}. Put ${counterPhrase(effect.counter, 1)} on this land.`,
    rules: { generatableTargets: [], checkParams: noParams },
    listings: { mana: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'mana' },
  }),

  defineEffectKind({
    /** Noxious Bayou: Add {B} or {G}. You get a poison counter. */
    schema: z.strictObject({
      kind: z.literal('addManaAndGetPoisonCounter'),
      produces: z.array(ManaColorSchema).min(1).max(5),
    }),
    render: (effect) => `Add ${renderManaChoice(effect.produces)}. You get a poison counter.`,
    rules: { generatableTargets: [], checkParams: noParams },
    listings: { mana: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'mana' },
  }),

  defineEffectKind({
    /** Opal Palace & Study Hall: Add one mana (commander identity / any color) with commander-cast counter or scry rider. */
    schema: z.strictObject({
      kind: z.literal('addManaCommanderIdentityWithCounterRider'),
      rider: z.enum(['counters', 'scry']),
    }),
    render: (effect) =>
      effect.rider === 'counters'
        ? "Add one mana of any color in your commander's color identity. If you spend this mana to cast your commander, it enters with a number of additional +1/+1 counters on it equal to the number of times it's been cast from the command zone this game."
        : "Add one mana of any color. When you spend this mana to cast your commander, scry X, where X is the number of times it's been cast from the command zone this game.",
    rules: { generatableTargets: [], checkParams: noParams },
    listings: { mana: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'mana' },
  }),

  defineEffectKind({
    /** Cabal Coffers & Urza's Workshop: Add {M} for each <subtype> you control. */
    schema: z.strictObject({
      kind: z.literal('addManaPerControlledSubtype'),
      produces: ManaColorSchema,
      subtype: z.string().min(1).max(40),
      landWord: z.literal(true).optional(),
    }),
    render: (effect) =>
      `Add {${effect.produces}} for each ${effect.subtype}${effect.landWord === true ? ' land' : ''} you control.`,
    rules: { generatableTargets: [], checkParams: noParams },
    listings: { mana: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'mana' },
  }),

  defineEffectKind({
    /** Ba Sing Se: Earthbend N (target land you control becomes 0/0 haste creature still a land, put N +1/+1 counters, delayed return tapped if dies/exiled). */
    schema: z.strictObject({
      kind: z.literal('earthbend'),
      value: z.int().min(1).max(10),
      target: TargetSpecSchema,
      printedReminder: z.literal(true).optional(),
    }),
    render: (effect) => {
      const base = `Earthbend ${String(effect.value)}.`;
      if (effect.printedReminder !== true) return base;
      return `${base} (Target land you control becomes a 0/0 creature with haste that's still a land. Put ${numberWord(effect.value)} +1/+1 counters on it. When it dies or is exiled, return it to the battlefield tapped.)`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPermanentYouControl'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Ominous Cemetery: Target creature's owner shuffles it into their library. */
    schema: z.strictObject({
      kind: z.literal('targetCreatureOwnerShufflesIntoLibrary'),
      target: TargetSpecSchema,
    }),
    render: () => "Target creature's owner shuffles it into their library.",
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'destroy' },
  }),

  defineEffectKind({
    /** Nesting Grounds: Move a counter from target permanent you control onto a second target permanent. */
    schema: z.strictObject({
      kind: z.literal('moveCounterBetweenTargetPermanents'),
      target: TargetSpecSchema,
    }),
    render: () => 'Move a counter from target permanent you control onto a second target permanent.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPermanentYouControl'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Endless Sands & Safe Haven: Exile target creature you control linked to this land. */
    schema: z.strictObject({
      kind: z.literal('exileTargetCreatureLinkedToSource'),
      target: TargetSpecSchema,
    }),
    render: () => 'Exile target creature you control.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreatureYouControl'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Endless Sands & Safe Haven: Return each (creature) card exiled with this land to the battlefield under its owner's control. */
    schema: z.strictObject({
      kind: z.literal('returnAllLinkedExiledCreaturesToOwners'),
      creatureWord: z.literal(true).optional(),
    }),
    render: (effect) =>
      effect.creatureWord === true
        ? "Return each creature card exiled with this land to the battlefield under its owner's control."
        : "Return each card exiled with this land to the battlefield under its owner's control.",
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** DFT Roads cycle (Country/Reef/Foul/Rocky/Wild Roads): Create a 1/1 colorless Pilot creature token (crews Vehicles +2). */
    schema: z.strictObject({
      kind: z.literal('createPilotTokenForRoads'),
    }),
    render: () =>
      'Create a 1/1 colorless Pilot creature token with "This token saddles Mounts and crews Vehicles as though its power were 2 greater."',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Dalkovan Encampment: Whenever you attack this turn, create two 1/1 red Warrior tokens tapped and attacking, sacrifice at next end step. */
    schema: z.strictObject({
      kind: z.literal('createTwoAttackingWarriorsDelayedSacrificeOnAttackThisTurn'),
    }),
    render: () =>
      'Whenever you attack this turn, create two 1/1 red Warrior creature tokens that are tapped and attacking. Sacrifice them at the beginning of the next end step.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** The Black Gate: Choose a player with the most life or tied for most life. Target creature can't be blocked by creatures that player controls this turn. */
    schema: z.strictObject({
      kind: z.literal('targetCreatureCantBeBlockedByMostLifePlayerThisTurn'),
      target: TargetSpecSchema,
    }),
    render: () =>
      "Choose a player with the most life or tied for most life. Target creature can't be blocked by creatures that player controls this turn.",
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Nivix, Aerie of the Firemind: Exile the top card of your library. Until your next turn, you may cast it if it's an instant or sorcery spell. */
    schema: z.strictObject({
      kind: z.literal('exileTopMayCastInstantOrSorceryUntilNextTurn'),
    }),
    render: () =>
      "Exile the top card of your library. Until your next turn, you may cast it if it's an instant or sorcery spell.",
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Mech Hangar: Target Vehicle becomes an artifact creature until end of turn. */
    schema: z.strictObject({
      kind: z.literal('targetVehicleBecomesArtifactCreatureUntilEot'),
      target: TargetSpecSchema,
    }),
    render: () => 'Target Vehicle becomes an artifact creature until end of turn.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPermanent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Isolated Watchtower: Scry 1, then you may reveal the top card of your library. If a basic land card is revealed this way, put it onto the battlefield tapped. */
    schema: z.strictObject({
      kind: z.literal('scryOneMayRevealBasicLandOntoBattlefieldTapped'),
    }),
    render: () =>
      'Scry 1, then you may reveal the top card of your library. If a basic land card is revealed this way, put it onto the battlefield tapped.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Bucolic Ranch: Look at the top card of your library. If it's a <subtype> card, reveal to hand; else may bottom. */
    schema: z.strictObject({
      kind: z.literal('lookTopMayRevealSubtypeToHandOrBottom'),
      subtype: z.string().min(1).max(40),
    }),
    render: (effect) =>
      `Look at the top card of your library. If it's a ${effect.subtype} card, you may reveal it and put it into your hand. If you don't put it into your hand, you may put it on the bottom of your library.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Secret Tunnel: Two target creatures you control that share a creature type can't be blocked this turn. */
    schema: z.strictObject({
      kind: z.literal('targetCreaturesSharingTypeCantBeBlockedThisTurn'),
      target: TargetSpecSchema,
    }),
    render: () => "Two target creatures you control that share a creature type can't be blocked this turn.",
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreatureYouControl'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Griffin Canyon: Untap target <subtype>. If it's a creature, it gets +P/+T until end of turn. */
    schema: z.strictObject({
      kind: z.literal('untapTargetSubtypeAndIfCreaturePump'),
      target: TargetSpecSchema,
      subtype: z.string().min(1).max(40),
      power: z.int(),
      toughness: z.int(),
    }),
    render: (effect) =>
      `Untap target ${effect.subtype}. If it's a creature, it gets +${String(effect.power)}/+${String(effect.toughness)} until end of turn.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPermanent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Bretagard Stronghold: Put a +1/+1 counter on each of up to two target creatures you control. They gain vigilance and lifelink until end of turn. */
    schema: z.strictObject({
      kind: z.literal('putCountersOnUpToTwoTargetsAndGrantKeywords'),
      target: TargetSpecSchema,
      maxTargets: z.int().min(1).max(4),
      keywords: z.array(KeywordSchema).min(1).max(3),
    }),
    render: (effect) =>
      `Put a +1/+1 counter on each of up to ${numberWord(effect.maxTargets)} target creatures you control. They gain ${joinWithAnd(effect.keywords.map((k) => KEYWORD_PRINT_NAMES[k].toLowerCase()))} until end of turn.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreatureYouControl'],
      checkParams: noParams,
    },
    listings: { targetCount: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Axgard Armory: Search your library for an Aura card and/or an Equipment card, reveal them, put them into your hand, then shuffle. */
    schema: z.strictObject({
      kind: z.literal('searchLibraryForAuraAndOrEquipmentToHand'),
    }),
    render: () =>
      'Search your library for an Aura card and/or an Equipment card, reveal them, put them into your hand, then shuffle.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Fertile Thicket: You may look at top N cards, reveal up to one basic land on top, rest bottom. */
    schema: z.strictObject({
      kind: z.literal('lookTopRevealBasicLandToTopRestBottom'),
      lookCount: z.int().min(1).max(10),
    }),
    render: (effect) =>
      `You may look at the top ${numberWord(effect.lookCount)} cards of your library. If you do, reveal up to one basic land card from among them, then put that card on top of your library and the rest on the bottom in any order.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Monumental Henge: Look at top N cards, reveal historic card to hand, rest bottom random. */
    schema: z.strictObject({
      kind: z.literal('lookTopRevealHistoricToHandRestBottom'),
      lookCount: z.int().min(1).max(10),
    }),
    render: (effect) =>
      `Look at the top ${numberWord(effect.lookCount)} cards of your library. You may reveal a historic card from among them and put it into your hand. Put the rest on the bottom of your library in a random order.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Takenuma, Abandoned Mire: Mill N cards, then return a creature or planeswalker card from your graveyard to your hand. */
    schema: z.strictObject({
      kind: z.literal('millThenReturnCreatureOrPlaneswalkerFromGraveyard'),
      millCount: z.int().min(1).max(10),
    }),
    render: (effect) =>
      `Mill ${numberWord(effect.millCount)} cards, then return a creature or planeswalker card from your graveyard to your hand.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** The World Tree: Search your library for any number of <subtype> cards, put them onto the battlefield, then shuffle. */
    schema: z.strictObject({
      kind: z.literal('searchLibraryAnyNumberOfSubtypeOntoBattlefield'),
      subtype: z.string().min(1).max(40),
    }),
    render: (effect) =>
      `Search your library for any number of ${effect.subtype} cards, put them onto the battlefield, then shuffle.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Archway of Innovation: The next spell you cast this turn has improvise. */
    schema: z.strictObject({
      kind: z.literal('nextSpellHasImproviseThisTurn'),
    }),
    render: () => 'The next spell you cast this turn has improvise.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Spymaster's Vault & Villainous Hideout: Target creature you control connives (1 or X = creatures died this turn). */
    schema: z.strictObject({
      kind: z.literal('targetCreatureConnivesX'),
      target: TargetSpecSchema,
      countMode: z.enum(['one', 'creaturesDiedThisTurn']),
    }),
    render: (effect) =>
      effect.countMode === 'one'
        ? 'Target creature you control connives.'
        : 'Target creature you control connives X, where X is the number of creatures that died this turn.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreatureYouControl'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Diamond City: Move a counter of `counter` from this land onto target creature. */
    schema: z.strictObject({
      kind: z.literal('moveCounterFromSelfToTargetCreature'),
      target: TargetSpecSchema,
      counter: CounterKindSchema,
    }),
    render: (effect) => `Move a ${counterName(effect.counter)} counter from this land onto target creature.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Edgewall Inn: Return target card that has an Adventure from your graveyard to your hand. */
    schema: z.strictObject({
      kind: z.literal('returnAdventureCardFromGraveyardToHand'),
      target: TargetSpecSchema,
    }),
    render: () => 'Return target card that has an Adventure from your graveyard to your hand.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCardInYourGraveyard'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Abstergo Entertainment: Return up to one target historic card from your graveyard to your hand, then exile all graveyards. */
    schema: z.strictObject({
      kind: z.literal('returnHistoricCardFromGraveyardAndExileAllGraveyards'),
      target: TargetSpecSchema,
    }),
    render: () =>
      'Return up to one target historic card from your graveyard to your hand, then exile all graveyards.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCardInYourGraveyard'],
      checkParams: noParams,
    },
    listings: { targetCount: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Sokenzan, Crucible of Defiance: Create N P/T tokens. They gain haste until end of turn. */
    schema: z.strictObject({
      kind: z.literal('createTokensWithHasteUntilEot'),
      count: z.int().min(1).max(6),
      power: z.int().min(0).max(20),
      toughness: z.int().min(1).max(20),
      colors: z.array(ColorSchema).max(5),
      subtypes: z.array(z.string().min(1).max(40)).min(1).max(3),
    }),
    render: (effect) => {
      const colorWord =
        effect.colors.length === 0 ? 'colorless' : joinWithAnd(effect.colors.map((c) => COLOR_WORDS[c]));
      const qty = effect.count === 1 ? 'a' : numberWord(effect.count);
      const noun = effect.count === 1 ? 'token' : 'tokens';
      const pron = effect.count === 1 ? 'It gains' : 'They gain';
      return `Create ${qty} ${String(effect.power)}/${String(effect.toughness)} ${colorWord} ${effect.subtypes.join(' ')} creature ${noun}. ${pron} haste until end of turn.`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Arid Archway: Return a land you control to its owner's hand. If another <subtype> was returned this way, surveil N. */
    schema: z.strictObject({
      kind: z.literal('returnLandYouControlToHandIfSubtypeSurveil'),
      subtype: z.string().min(1).max(40),
      surveilCount: z.int().min(1).max(5),
    }),
    render: (effect) =>
      `Return a land you control to its owner's hand. If another ${effect.subtype} was returned this way, surveil ${String(effect.surveilCount)}.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Minas Morgul, Dark Fortress: Put a shadow counter on target creature. For as long as it has a shadow counter on it, it's a Wraith in addition to its other types. */
    schema: z.strictObject({
      kind: z.literal('putShadowCounterMakeWraith'),
      target: TargetSpecSchema,
    }),
    render: () =>
      "Put a shadow counter on target creature. For as long as that creature has a shadow counter on it, it's a Wraith in addition to its other types.",
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Boromir, Warden of the Tower: counter that spell (triggering spell on stack). */
    schema: z.strictObject({
      kind: z.literal('counterTriggeringSpell'),
    }),
    render: () => 'Counter that spell.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Barad-dûr: Amass Orcs X. */
    schema: z.strictObject({
      kind: z.literal('amassChosenX'),
      subtype: z.string().min(1).max(30),
    }),
    render: (effect) => `Amass ${effect.subtype} X.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Horizon of Progress: You may put a land card from your hand onto the battlefield tapped. */
    schema: z.strictObject({
      kind: z.literal('putLandFromHandOntoBattlefieldTappedOptional'),
    }),
    render: () => 'You may put a land card from your hand onto the battlefield tapped.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Call of the Ring: You may pay 2 life. If you do, draw a card. */
    schema: z.strictObject({
      kind: z.literal('optionalPayLifeAndDraw'),
      life: z.int().min(1).max(10),
      drawCount: z.int().min(1).max(5),
    }),
    render: (effect) =>
      `You may pay ${String(effect.life)} life. If you do, draw ${effect.drawCount === 1 ? 'a card' : `${numberWord(effect.drawCount)} cards`}.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
