/**
 * Pareto 27A general CR-faithful effect family for:
 * - Commander Wills & Kicked/Entwine modal payoffs (Jeska's Will, Road of Return,
 *   Plunge into Darkness, Will of the Abzan, Inscription of Insight)
 * - Choose-a-card-name extraction & library/hand/ban actions (Dispossess, Lost Legacy,
 *   Cranial Extraction, Unmoored Ego, Ancient Vendetta, Necromentia, Thought Hemorrhage,
 *   Extirpate, Brain Pry, Cabal Therapy, Conjurer's Ban, Tunnel Vision, Spoils of the Vault,
 *   Predict, Foreshadow, Desperate Research, Diviner's Lockbox, Mindblaze)
 * - Multi-target token copies & temporary clones (Hate Mirage, Twinflame, Polymorphous Rush,
 *   Cytoshape, Nanogene Conversion, Loki, Masterful Replication, Dominion Infiltration, Rebuild the City)
 * - Hidden-value guess & damage-radiating / protection triggers (Master of Predicaments, Arcbond,
 *   Gideon's Sacrifice, Silhouette, Glyph of Life)
 * - Choose-quality sweeps (Extinction Event, Mutinous Massacre, Sudden Demise, Expel the Interlopers,
 *   By Invitation Only, Void, Persecute, Searing Rays, Prismatic Boon, Standardize, Unnatural Selection,
 *   Abundant Harvest, Fertile Imagination, Blood Oath, Vigean Intuition)
 * - Generalized Choose-target spells & triggers (Blast of Genius, Comet Storm, Strength of the Tajuru,
 *   Cauldron of Souls, Cauldron Haze, Sandstone Oracle, Slithermuse, Spectral Searchlight, Offerings,
 *   Conditional Fights, Run Away Together, Incriminate, Split the Party, Last One Standing, Mandate of Abaddon,
 *   V.A.T.S., Wild Swing, Reincarnation, Rushed Rebirth, Aether Gust, Subtlety, Galvanic Discharge,
 *   Aether Spike, Jolted Awake, Brought Back, Continue?, Cosmic Rebirth, Command the Dreadhorde, etc.)
 * - Remaining removal.exile and removal.destroy patterns (Time to Reflect, You Cannot Pass!,
 *   Telim'Tor's Edict, Excise, Selesnya Eulogist, General's Enforcer, Armored Scrapgorger,
 *   Zombie Cannibal, Spell Queller, Ashiok's Erasure, Smirking Spelljacker, Titan's Presence,
 *   Anoint with Affliction, Suspend Aggression, The Grand Tour, Dauthi Cutthroat, Bounty Hunter,
 *   Pentarch Paladin, Ugin, Brainspoil, Premature Burial, Tsabo's Assassin, Glissa Sunseeker,
 *   Deathbringer Liege, Diaochan, Bladegriff Prototype, Break the Ice, Volcanic Offering, etc.)
 */
import { z } from 'zod';
import { TargetSpecSchema } from '../targets';
import { numberWord } from '../text-util';
import {
  CardKindSchema,
  ColorSchema,
  COLOR_WORDS,
  KeywordSchema,
  ManaColorSchema,
  SUBTYPE_PATTERN,
} from '../vocabulary';
import { defineEffectKind } from './family';

const noParams = () => [];

export const pareto27aModalRemovalFamily = [
  // 1. Add mana per card in target opponent's hand (Jeska's Will)
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('addManaForOpponentHandSize'),
      color: ManaColorSchema,
      target: TargetSpecSchema,
    }),
    render: (effect) => `Add {${effect.color}} for each card in target opponent's hand.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetOpponent', 'targetPlayer'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
    listings: { mana: true },
  }),

  // 2. Put your commander into your hand from the command zone (Road of Return)
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('returnCommanderToHand'),
    }),
    render: () => 'Put your commander into your hand from the command zone.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 3. Sacrifice any number of creatures; gain N life per sacrifice (Plunge into Darkness mode 1)
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('sacrificeAnyNumberGainLife'),
      cardType: CardKindSchema,
      lifePerSacrifice: z.int().min(1).max(10),
    }),
    render: (effect) =>
      `Sacrifice any number of ${effect.cardType}s. You gain ${String(effect.lifePerSacrifice)} life for each ${effect.cardType} sacrificed this way.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 4. Pay any amount of life, look at top X, put one into hand, exile rest (Plunge into Darkness mode 2)
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('payAnyLifeLookTopOneToHandRestExile'),
    }),
    render: () =>
      'Pay any amount of life, then look at that many cards from the top of your library. Put one of those cards into your hand and exile the rest.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 5. Any number of target opponents each sacrifice greatest-power creature and lose N life (Will of the Abzan)
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('opponentsSacrificeGreatestPowerAndLoseLife'),
      target: TargetSpecSchema,
      lifeLoss: z.int().min(0).max(10),
    }),
    render: (effect) =>
      effect.lifeLoss > 0
        ? `Any number of target opponents each sacrifice a creature with the greatest power among creatures that player controls and lose ${String(effect.lifeLoss)} life.`
        : 'Any number of target opponents each sacrifice a creature with the greatest power among creatures that player controls.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetOpponent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
    listings: { targetCount: true, anyNumberTarget: true },
  }),

  // 6. Target player creates an X/X token where X is their hand size (Inscription of Insight mode 3)
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('createTokenEqualToTargetHandSize'),
      target: TargetSpecSchema,
      colors: z.array(ColorSchema).min(1).max(5),
      subtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).min(1).max(3),
    }),
    render: (effect) => {
      const colorWords = effect.colors.map((c) => COLOR_WORDS[c]).join(' and ');
      return `Target player creates an X/X ${colorWords} ${effect.subtypes.join(' ')} creature token, where X is the number of cards in their hand.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPlayer', 'targetOpponent', 'noTarget'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 7. CR 201.4 surgical / cranial extraction of named cards (Dispossess, Lost Legacy, Cranial Extraction,
  //    Unmoored Ego, Ancient Vendetta, Necromentia, Thought Hemorrhage, Extirpate)
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('extractNamedCards'),
      nameConstraint: z.enum([
        'any',
        'nonland',
        'artifact',
        'nonartifactNonland',
        'nonbasicLand',
        'targetGraveyardCard',
      ]),
      target: TargetSpecSchema,
      maxCount: z.union([z.literal('any'), z.int().min(1).max(10)]),
      followup: z
        .enum(['none', 'drawPerHandExiled', 'zombieTokenPerHandExiled', 'damagePerHandRevealed'])
        .optional(),
      damagePerCard: z.int().min(1).max(10).optional(),
    }),
    render: (effect) => {
      if (effect.nameConstraint === 'targetGraveyardCard') {
        return "Choose target card in a graveyard other than a basic land card. Search its owner's graveyard, hand, and library for all cards with the same name as that card and exile them. Then that player shuffles.";
      }
      const constraintText: Record<Exclude<typeof effect.nameConstraint, 'targetGraveyardCard'>, string> = {
        any: 'a card name',
        nonland: 'a nonland card name',
        artifact: 'an artifact card name',
        nonartifactNonland: 'a nonartifact, nonland card name',
        nonbasicLand: 'a card name other than a basic land card name',
      };
      const who = effect.target.kind === 'targetOpponent' ? "target opponent's" : "target player's";
      const qty =
        effect.maxCount === 'any' ? 'any number of cards' : `up to ${numberWord(effect.maxCount)} cards`;
      const extra =
        effect.followup === 'drawPerHandExiled'
          ? ' That player shuffles, then draws a card for each card exiled from their hand this way.'
          : effect.followup === 'zombieTokenPerHandExiled'
            ? ' That player shuffles, then creates a 2/2 black Zombie creature token for each card exiled from their hand this way.'
            : effect.followup === 'damagePerHandRevealed'
              ? ` Target player reveals their hand. This spell deals ${String(effect.damagePerCard ?? 3)} damage to that player for each card with the chosen name revealed this way. Then that player shuffles.`
              : ' Then that player shuffles.';
      return `Choose ${constraintText[effect.nameConstraint]}. Search ${who} graveyard, hand, and library for ${qty} with the chosen name and exile them.${extra}`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [
        'targetOpponent',
        'targetPlayer',
        'targetCardInAGraveyard',
        'targetCardInOpponentsGraveyard',
      ],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  // 8. CR 201.4 non-extraction choose-a-card-name actions (Brain Pry, Cabal Therapy, Conjurer's Ban,
  //    Tunnel Vision, Spoils of the Vault, Predict, Foreshadow, Desperate Research, Diviner's Lockbox, Mindblaze)
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('chooseCardNameAction'),
      nameConstraint: z.enum(['any', 'nonland', 'nonbasicLand']),
      target: TargetSpecSchema,
      action: z.discriminatedUnion('kind', [
        z.strictObject({ kind: z.literal('revealHandDiscardOneOrDraw') }),
        z.strictObject({ kind: z.literal('revealHandDiscardAll') }),
        z.strictObject({ kind: z.literal('banSpellsAndLandsUntilNextTurn') }),
        z.strictObject({ kind: z.literal('tunnelVision') }),
        z.strictObject({ kind: z.literal('spoilsOfTheVault') }),
        z.strictObject({
          kind: z.literal('millCheckDraw'),
          hitDraw: z.int().min(1).max(4),
          missDraw: z.int().min(0).max(2),
        }),
        z.strictObject({
          kind: z.literal('revealTopPutNamedIntoHandExileRest'),
          count: z.int().min(1).max(10),
        }),
        z.strictObject({
          kind: z.literal('revealTopOneIfNamedSacrificeDraw'),
          drawCount: z.int().min(1).max(5),
        }),
        z.strictObject({
          kind: z.literal('mindblaze'),
          damage: z.int().min(1).max(20),
        }),
        z.strictObject({
          kind: z.literal('reduceNamedSpellCostThisTurn'),
          amount: z.int().min(1).max(5),
        }),
        z.strictObject({
          kind: z.literal('liarsPendulum'),
        }),
      ]),
    }),
    render: (effect) => {
      const noun =
        effect.nameConstraint === 'nonland'
          ? 'a nonland card name'
          : effect.nameConstraint === 'nonbasicLand'
            ? 'a card name other than a basic land card name'
            : 'a card name';
      switch (effect.action.kind) {
        case 'revealHandDiscardOneOrDraw':
          return `Choose ${noun}. Target player reveals their hand. That player discards a card with that name. If they can't, you draw a card.`;
        case 'revealHandDiscardAll':
          return `Choose ${noun}. Target player reveals their hand and discards all cards with that name.`;
        case 'banSpellsAndLandsUntilNextTurn':
          return `Choose ${noun}. Until your next turn, spells with the chosen name can't be cast and lands with the chosen name can't be played.`;
        case 'tunnelVision':
          return `Choose ${noun}. Target player reveals cards from the top of their library until a card with that name is revealed. If it is, that player puts the rest of the revealed cards into their graveyard and puts the card with the chosen name on top of their library. Otherwise, the player shuffles.`;
        case 'spoilsOfTheVault':
          return `Choose ${noun}. Reveal cards from the top of your library until you reveal a card with that name, then put that card into your hand. Exile all other cards revealed this way, and you lose 1 life for each of the exiled cards.`;
        case 'millCheckDraw':
          return effect.action.missDraw > 0
            ? `Choose ${noun}, then target player mills a card. If a card with the chosen name was milled this way, you draw ${numberWord(effect.action.hitDraw)} cards. Otherwise, you draw a card.`
            : `Choose ${noun}, then target opponent mills a card. If a card with the chosen name was milled this way, you draw a card.`;
        case 'revealTopPutNamedIntoHandExileRest':
          return `Choose ${noun}. Reveal the top ${numberWord(effect.action.count)} cards of your library and put all of them with that name into your hand. Exile the rest.`;
        case 'revealTopOneIfNamedSacrificeDraw':
          return `Choose ${noun}, then reveal the top card of your library. If that card has the chosen name, sacrifice this artifact and draw ${numberWord(effect.action.drawCount)} cards.`;
        case 'mindblaze':
          return `Choose ${noun} and a number greater than 0. Target player reveals their library. If that library contains exactly the chosen number of cards with the chosen name, this spell deals ${String(effect.action.damage)} damage to that player. Then that player shuffles.`;
        case 'reduceNamedSpellCostThisTurn':
          return `Choose ${noun}. Spells with the chosen name cost {${String(effect.action.amount)}} less to cast this turn.`;
        case 'liarsPendulum':
          return `Choose ${noun}. Target opponent guesses whether a card with that name is in your hand. You may reveal your hand. If you do and your opponent guessed wrong, draw a card.`;
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['noTarget', 'targetPlayer', 'targetOpponent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  // 9. Multi-target token copies with haste / delayed exile / animation (Hate Mirage, Twinflame,
  //    Dominion Infiltration, Rebuild the City)
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('copyTargetsWithHasteExileAtEndStep'),
      target: TargetSpecSchema,
      countPerTarget: z.int().min(1).max(5).optional(),
      haste: z.literal(true).optional(),
      exileAtEndStep: z.literal(true).optional(),
      changeling: z.literal(true).optional(),
      animateAs: z
        .strictObject({
          power: z.int().min(1).max(10),
          toughness: z.int().min(1).max(10),
          keywords: z.array(KeywordSchema).optional(),
        })
        .optional(),
    }),
    render: (effect) => {
      if (effect.animateAs !== undefined) {
        return `Choose target land. Create ${numberWord(effect.countPerTarget ?? 1)} tokens that are copies of it, except they're ${String(effect.animateAs.power)}/${String(effect.animateAs.toughness)} creatures in addition to their other types.`;
      }
      const hastePart = effect.haste === true ? ' Those tokens gain haste.' : '';
      const exilePart =
        effect.exileAtEndStep === true ? ' Exile them at the beginning of the next end step.' : '';
      return `For each chosen target, create a token that's a copy of that creature.${hastePart}${exilePart}`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [
        'targetCreature',
        'targetCreatureYouControl',
        'targetCreatureYouDontControl',
        'targetCreatureOpponentControls',
        'targetPermanent',
      ],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'copyNext' },
    listings: { targetCount: true, anyNumberTarget: true },
  }),

  // 10. Targets or other controlled permanents become copies of a chosen creature/artifact until EOT
  //     (Polymorphous Rush, Cytoshape, Nanogene Conversion, Loki, Masterful Replication, Sakashima's Will)
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('targetsBecomeCopyOfChosenCreature'),
      target: TargetSpecSchema,
      copyMode: z.enum([
        'targetBecomesCopyOfChosen',
        'targetsBecomeCopyOfChosen',
        'otherControlledBecomeCopyOfTarget',
        'allOtherCreaturesBecomeCopyOfTarget',
      ]),
      nonlegendarySource: z.literal(true).optional(),
      nonlegendaryCopy: z.literal(true).optional(),
      permanentType: z.enum(['creature', 'artifact']).optional(),
    }),
    render: (effect) => {
      const noun = effect.permanentType ?? 'creature';
      switch (effect.copyMode) {
        case 'targetBecomesCopyOfChosen':
          return `Choose a ${effect.nonlegendarySource === true ? 'nonlegendary ' : ''}${noun} on the battlefield. Target ${noun} becomes a copy of that ${noun} until end of turn.`;
        case 'targetsBecomeCopyOfChosen':
          return `Choose a ${noun} on the battlefield. Any number of target ${noun}s you control each become a copy of that ${noun} until end of turn.`;
        case 'otherControlledBecomeCopyOfTarget':
          return `Choose target ${noun} you control. Each other ${noun} you control becomes a copy of that ${noun} until end of turn${effect.nonlegendaryCopy === true ? ", except it isn't legendary" : ''}.`;
        case 'allOtherCreaturesBecomeCopyOfTarget':
          return `Choose target creature you control. Each other creature becomes a copy of that creature until end of turn${effect.nonlegendaryCopy === true ? ", except it isn't legendary" : ''}.`;
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [
        'noTarget',
        'targetCreature',
        'targetCreatureYouControl',
        'targetPermanentYouControl',
      ],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'copyNext' },
    listings: { targetCount: true, anyNumberTarget: true },
  }),

  // 11. Master of Predicaments — choose card in hand, damaged player guesses MV > threshold, cast free if wrong
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('masterOfPredicamentsGuess'),
      threshold: z.int().min(1).max(10),
    }),
    render: (effect) =>
      `Choose a card in your hand. That player guesses whether the card's mana value is greater than ${String(effect.threshold)}. If the player guessed wrong, you may cast the card without paying its mana cost.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 12. Arcbond & turn-scoped damage-link / damage-redirection on chosen creature
  //     (Arcbond, Gideon's Sacrifice, Silhouette, Glyph of Life)
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('arcbondRadiateDamage'),
      target: TargetSpecSchema,
      variant: z.enum([
        'radiateToEachOtherCreatureAndPlayer',
        'redirectAllDamageToChosenPermanent',
        'preventTargetedSpellOrAbilityDamage',
        'gainLifeEqualToAttackingDamage',
      ]),
    }),
    render: (effect) => {
      switch (effect.variant) {
        case 'radiateToEachOtherCreatureAndPlayer':
          return 'Choose target creature. Whenever that creature is dealt damage this turn, it deals that much damage to each other creature and each player.';
        case 'redirectAllDamageToChosenPermanent':
          return "Choose a creature or planeswalker you control. All damage that would be dealt this turn to you and permanents you control is dealt to the chosen permanent instead (if it's still on the battlefield).";
        case 'preventTargetedSpellOrAbilityDamage':
          return 'Choose target creature. If a spell or ability that targets that creature would cause a source to deal damage to that creature this turn, prevent that damage.';
        case 'gainLifeEqualToAttackingDamage':
          return 'Choose target Wall creature. Whenever that creature is dealt damage by an attacking creature this turn, you gain that much life.';
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['noTarget', 'targetCreature', 'targetCreatureYouControl'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  // 13. Choose-quality resolution sweeps & hand/library reveals
  //     (Extinction Event, Mutinous Massacre, Sudden Demise, Searing Rays, Persecute, Prismatic Boon,
  //      Expel the Interlopers, By Invitation Only, Void, My Deck is About a Seven, Standardize,
  //      Unnatural Selection, Abundant Harvest, Fertile Imagination, Blood Oath, Vigean Intuition)
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('chooseQualitySweep'),
      target: TargetSpecSchema,
      mode: z.discriminatedUnion('kind', [
        z.strictObject({ kind: z.literal('oddOrEvenExile') }),
        z.strictObject({ kind: z.literal('oddOrEvenDestroyAndThreaten') }),
        z.strictObject({ kind: z.literal('colorDamageX') }),
        z.strictObject({ kind: z.literal('colorDamagePerControlledCreature') }),
        z.strictObject({ kind: z.literal('colorRevealHandDiscardAll') }),
        z.strictObject({ kind: z.literal('colorProtectionXTargets') }),
        z.strictObject({ kind: z.literal('colorBlockDestroyTrigger') }),
        z.strictObject({
          kind: z.literal('numberDestroyMinPower'),
          min: z.int().min(0).max(10),
          max: z.int().min(1).max(20),
        }),
        z.strictObject({
          kind: z.literal('numberEachPlayerSacrifices'),
          min: z.int().min(0).max(10),
          max: z.int().min(1).max(20),
        }),
        z.strictObject({ kind: z.literal('numberVoidDestroyAndDiscard') }),
        z.strictObject({
          kind: z.literal('numberDamageTarget'),
          min: z.int().min(1).max(20),
          max: z.int().min(1).max(20),
        }),
        z.strictObject({ kind: z.literal('creatureTypeSetAllUntilEot') }),
        z.strictObject({ kind: z.literal('creatureTypeSetTargetUntilEot') }),
        z.strictObject({ kind: z.literal('creatureTypeShuffleGraveyardIntoLibrary') }),
        z.strictObject({ kind: z.literal('creatureTypeGrantHexproofIndestructible') }),
        z.strictObject({ kind: z.literal('landOrNonlandRevealToHand') }),
        z.strictObject({
          kind: z.literal('cardTypeRevealHandCreateTokens'),
          tokensPerCard: z.int().min(1).max(4),
        }),
        z.strictObject({
          kind: z.literal('cardTypeRevealHandDealDamage'),
          damagePerCard: z.int().min(1).max(5),
        }),
        z.strictObject({
          kind: z.literal('cardTypeRevealTopToHandRestGraveyard'),
          count: z.int().min(1).max(10),
        }),
      ]),
    }),
    render: (effect) => {
      switch (effect.mode.kind) {
        case 'oddOrEvenExile':
          return 'Choose odd or even. Exile each creature with mana value of the chosen quality. (Zero is even.)';
        case 'oddOrEvenDestroyAndThreaten':
          return 'Choose odd or even. Destroy each creature with mana value of the chosen quality. Then gain control of all creatures until end of turn. Untap them. They gain haste until end of turn. (Zero is even.)';
        case 'colorDamageX':
          return 'Choose a color. This spell deals X damage to each creature of the chosen color.';
        case 'colorDamagePerControlledCreature':
          return 'Choose a color. This spell deals damage to each player equal to the number of creatures of that color that player controls.';
        case 'colorRevealHandDiscardAll':
          return 'Choose a color. Target player reveals their hand and discards all cards of that color.';
        case 'colorProtectionXTargets':
          return 'Choose a color. X target creatures gain protection from the chosen color until end of turn.';
        case 'colorBlockDestroyTrigger':
          return 'Choose a color. Whenever this creature becomes blocked by a creature of that color this turn, destroy that creature.';
        case 'numberDestroyMinPower':
          return `Choose a number between ${String(effect.mode.min)} and ${String(effect.mode.max)}. Destroy all creatures with power greater than or equal to the chosen number.`;
        case 'numberEachPlayerSacrifices':
          return `Choose a number between ${String(effect.mode.min)} and ${String(effect.mode.max)}. Each player sacrifices that many creatures of their choice.`;
        case 'numberVoidDestroyAndDiscard':
          return 'Choose a number. Destroy all artifacts and creatures with mana value equal to that number. Then target player reveals their hand and discards all nonland cards with mana value equal to the number.';
        case 'numberDamageTarget':
          return `Choose a number between ${String(effect.mode.min)} and ${String(effect.mode.max)}. This spell deals that much damage to target creature.`;
        case 'creatureTypeSetAllUntilEot':
          return 'Choose a creature type other than Wall. Each creature becomes that type until end of turn.';
        case 'creatureTypeSetTargetUntilEot':
          return 'Choose a creature type other than Wall. Target creature becomes that type until end of turn.';
        case 'creatureTypeShuffleGraveyardIntoLibrary':
          return 'Choose a creature type. Shuffle all creature cards of that type from your graveyard into your library.';
        case 'creatureTypeGrantHexproofIndestructible':
          return 'Choose a creature type. Other permanents you control of that type gain hexproof and indestructible until end of turn.';
        case 'landOrNonlandRevealToHand':
          return 'Choose land or nonland. Reveal cards from the top of your library until you reveal a card of the chosen kind. Put that card into your hand and the rest on the bottom of your library in a random order.';
        case 'cardTypeRevealHandCreateTokens':
          return 'Choose a card type. Target opponent reveals their hand. Create two 1/1 green Saproling creature tokens for each card of the chosen type revealed this way.';
        case 'cardTypeRevealHandDealDamage':
          return `Choose a card type. Target opponent reveals their hand. This spell deals ${String(effect.mode.damagePerCard)} damage to that player for each card of the chosen type revealed this way.`;
        case 'cardTypeRevealTopToHandRestGraveyard':
          return `Choose a card type, then reveal the top ${numberWord(effect.mode.count)} cards of your library. Put all cards of the chosen type revealed this way into your hand and the rest into your graveyard.`;
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['noTarget', 'targetCreature', 'targetPlayer', 'targetOpponent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
    listings: { targetCount: true, anyNumberTarget: true },
  }),

  // 14. Generalized Choose-target spells & abilities (Blast of Genius, Comet Storm, Strength of the Tajuru,
  //     Cauldron of Souls/Haze, Sandstone Oracle, Slithermuse, Spectral Searchlight, Offerings, Fights,
  //     Run Away Together, Incriminate, Split the Party, Last One Standing, Fortunate Few, Mandate of Abaddon,
  //     V.A.T.S., Wild Swing, Reincarnation, Rushed Rebirth, Aether Gust, Subtlety, Galvanic Discharge,
  //     Aether Spike, Jolted Awake, Grave Strength, Colossal Badger, Quag Feast, Swallowed by Leviathan,
  //     Judge Unworthy, Erratic Mutation, Brought Back, Continue?, Sudden Salvation, Salvager of Ruin,
  //     Cosmic Rebirth, Command the Dreadhorde, Turnabout, Moonlight Hunt, Curious Herd, Will of the Mardu,
  //     Call the Coppercoats, Willowdusk, Scheming Symmetry, Haunt the Network, Fall of Kroog, etc.)
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('chooseTargetAction'),
      target: TargetSpecSchema,
      action: z.discriminatedUnion('kind', [
        z.strictObject({ kind: z.literal('blastOfGenius'), drawCount: z.int().min(1).max(6) }),
        z.strictObject({ kind: z.literal('drawDifferenceIfOpponentHasMoreCards') }),
        z.strictObject({ kind: z.literal('grantPersistUntilEndOfTurn') }),
        z.strictObject({
          kind: z.literal('multikickerTargetsX'),
          payload: z.enum(['damage', 'plusOneCounters']),
        }),
        z.strictObject({
          kind: z.literal('conditionalFight'),
          variant: z.enum([
            'blizzardBrawl',
            'tailSwipe',
            'malametBattleGlyph',
            'joust',
            'hogMonkeyRampage',
            'grimContest',
            'rivalsDuel',
            'beastieBeatdown',
          ]),
        }),
        z.strictObject({ kind: z.literal('bounceTwoDifferentControllers') }),
        z.strictObject({
          kind: z.literal('sameControllerTwoCreatures'),
          variant: z.enum(['sacrificeOne', 'sacrificeOneBounceOther', 'damageFiveCantBlockOther']),
        }),
        z.strictObject({ kind: z.literal('splitTheParty') }),
        z.strictObject({
          kind: z.literal('surviveOneDestroyRest'),
          variant: z.enum(['lastOneStanding', 'fortunateFew', 'niptonLottery']),
        }),
        z.strictObject({ kind: z.literal('destroyLessPowerThanTarget') }),
        z.strictObject({ kind: z.literal('destroyEqualToughnessTargets') }),
        z.strictObject({ kind: z.literal('destroyOneOfTargetsAtRandom') }),
        z.strictObject({
          kind: z.literal('delayedDeathReturn'),
          variant: z.enum(['reincarnation', 'rushedRebirth', 'togetherForever']),
        }),
        z.strictObject({
          kind: z.literal('putOnTopOrBottomOfLibrary'),
          topDamage: z.int().min(0).max(5).optional(),
        }),
        z.strictObject({
          kind: z.literal('energyPayTarget'),
          energyGain: z.int().min(1).max(5),
          effect: z.enum(['damagePermanent', 'counterUnlessPayPerEnergy', 'reanimateExactMv']),
        }),
        z.strictObject({
          kind: z.literal('millThenTargetPayoff'),
          millCount: z.int().min(1).max(6),
          payoff: z.enum([
            'plusOnePerCreatureInGraveyard',
            'plusOnePerCreatureMilled',
            'destroyIfMvAtMostGraveyard',
            'surveilCounterUnlessPayGraveyard',
          ]),
        }),
        z.strictObject({
          kind: z.literal('revealTopDamageOrPump'),
          variant: z.enum(['judgeUnworthy', 'erraticMutation']),
        }),
        z.strictObject({
          kind: z.literal('returnGraveyardPutThisTurn'),
          destination: z.enum(['battlefield', 'battlefieldTapped', 'hand']),
          drawPerOpponent: z.literal(true).optional(),
        }),
        z.strictObject({ kind: z.literal('cosmicRebirth'), maxMvForBattlefield: z.int().min(1).max(6) }),
        z.strictObject({ kind: z.literal('commandTheDreadhorde') }),
        z.strictObject({
          kind: z.literal('offeringPair'),
          variant: z.enum(['sylvan', 'benevolent', 'infernal', 'intellectual']),
        }),
        z.strictObject({ kind: z.literal('choosePlayerAddMana'), amount: z.int().min(1).max(3) }),
        z.strictObject({ kind: z.literal('turnabout') }),
        z.strictObject({
          kind: z.literal('tribalPackDealsPowerDamage'),
          subtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).min(1).max(3),
        }),
        z.strictObject({
          kind: z.literal('createTokensEqualToTargetControlledCount'),
          countKind: z.enum(['artifact', 'creature']),
          tokenPower: z.int().min(1).max(6),
          tokenToughness: z.int().min(1).max(6),
          tokenColor: ColorSchema,
          tokenSubtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).min(1).max(2),
        }),
        z.strictObject({ kind: z.literal('willowduskCounters') }),
        z.strictObject({ kind: z.literal('schemingSymmetry') }),
        z.strictObject({ kind: z.literal('hauntTheNetwork') }),
        z.strictObject({ kind: z.literal('fallOfKroog') }),
        z.strictObject({ kind: z.literal('riftsweeper') }),
        z.strictObject({ kind: z.literal('livingLibrary') }),
        z.strictObject({ kind: z.literal('expelTheUnworthy') }),
        z.strictObject({ kind: z.literal('eaglesBounceAndDelayedTokens') }),
        z.strictObject({
          kind: z.literal('tapAndConditionalStunOrFreeze'),
          variant: z.enum(['celestialRegulator', 'vengefulVillagers']),
        }),
        z.strictObject({ kind: z.literal('thoughtStalkerDiscard') }),
        z.strictObject({ kind: z.literal('reptilianRecruiterSteal') }),
        z.strictObject({ kind: z.literal('glamerGifterSetPt') }),
        z.strictObject({ kind: z.literal('showstoppingSurprise') }),
        z.strictObject({ kind: z.literal('sewersOfEstark') }),
        z.strictObject({ kind: z.literal('boreasCharger') }),
        z.strictObject({ kind: z.literal('elsewhereFlask') }),
        z.strictObject({ kind: z.literal('putShieldCounter') }),
        z.strictObject({ kind: z.literal('goadTargetCreature') }),
        z.strictObject({ kind: z.literal('putLandFromHandOntoBattlefieldTapped') }),
        z.strictObject({ kind: z.literal('moveAllCountersBetweenTwoTargets') }),
        z.strictObject({ kind: z.literal('removeAllCountersDrawForEach') }),
        z.strictObject({ kind: z.literal('wheelMayDiscardDrawFive') }),
        z.strictObject({ kind: z.literal('grantFlashbackToGraveyardInstantsSorceries') }),
        z.strictObject({ kind: z.literal('opponentChoosesCreatureYouGainControl') }),
        z.strictObject({ kind: z.literal('doubleCountersOnTargetOrSelf') }),
        z.strictObject({
          kind: z.literal('returnPermanentCardFromGraveyardToHandOrTop'),
          toTop: z.literal(true).optional(),
        }),
        z.strictObject({ kind: z.literal('damageEqualToControlledCreatures') }),
        z.strictObject({ kind: z.literal('damageEqualToControlledLands') }),
        z.strictObject({ kind: z.literal('millThreeReturnLandFromGraveyardToHand') }),
        z.strictObject({ kind: z.literal('discardUpToXDrawThatMany') }),
        z.strictObject({ kind: z.literal('exileTargetPlayerTopPlayAnyColor') }),
        z.strictObject({ kind: z.literal('drawCardAndLoseLife'), lifeLoss: z.int().min(1).max(5) }),
        z.strictObject({ kind: z.literal('counterUnlessPayGeneric'), generic: z.int().min(1).max(10) }),
        z.strictObject({ kind: z.literal('teamGainLifelinkIndestructibleProtColors') }),
        z.strictObject({ kind: z.literal('returnLandFromGraveyardTapped') }),
        z.strictObject({ kind: z.literal('returnCreatureFromGraveyardTapped') }),
        z.strictObject({ kind: z.literal('blinkAnotherAtEndStep') }),
        z.strictObject({ kind: z.literal('removeUpToNCounters'), count: z.int().min(1).max(10) }),
        z.strictObject({ kind: z.literal('clarionUltimatum') }),
        z.strictObject({ kind: z.literal('orderOfSuccession') }),
        z.strictObject({ kind: z.literal('territorialHellkite') }),
        z.strictObject({ kind: z.literal('sparkshaperVisionary') }),
        z.strictObject({ kind: z.literal('cruelEntertainment') }),
        z.strictObject({ kind: z.literal('mimeofacture') }),
        z.strictObject({ kind: z.literal('museVesselExile') }),
        z.strictObject({ kind: z.literal('museVesselPlay') }),
        z.strictObject({
          kind: z.literal('putPlusOneCounterAndGainKeywords'),
          keywords: z.array(KeywordSchema).min(1).max(3),
        }),
        z.strictObject({ kind: z.literal('phaseOutPermanent') }),
        z.strictObject({ kind: z.literal('preventNextLandDestruction') }),
        z.strictObject({ kind: z.literal('drawIfControlPermanentWithCounter') }),
        z.strictObject({ kind: z.literal('plusOnePerCreatureLeftBattlefield') }),
        z.strictObject({ kind: z.literal('exileSelfReturnUnderOpponentControl') }),
        z.strictObject({ kind: z.literal('blinkSelfTapped') }),
      ]),
    }),
    render: (effect, ctx) => {
      const targetText = ctx.who(effect.target);
      const a = effect.action;
      switch (a.kind) {
        case 'blastOfGenius':
          return `Choose ${targetText}. Draw ${numberWord(a.drawCount)} cards, then discard a card. ${ctx.cardName} deals damage equal to the discarded card's mana value to that permanent or player.`;
        case 'drawDifferenceIfOpponentHasMoreCards':
          return 'Choose an opponent. If that player has more cards in hand than you, draw cards equal to the difference.';
        case 'grantPersistUntilEndOfTurn':
          return `Choose ${targetText}. Each of those creatures gains persist until end of turn.`;
        case 'multikickerTargetsX':
          return a.payload === 'damage'
            ? `Choose ${targetText}, then choose another target for each time this spell was kicked. ${ctx.cardName} deals X damage to each of them.`
            : `Choose ${targetText}, then choose another target creature for each time this spell was kicked. Put X +1/+1 counters on each of them.`;
        case 'conditionalFight':
          return "Choose target creature you control and target creature you don't control. They fight each other.";
        case 'bounceTwoDifferentControllers':
          return "Choose two target creatures controlled by different players. Return those creatures to their owners' hands.";
        case 'sameControllerTwoCreatures':
          return a.variant === 'sacrificeOne'
            ? 'Choose two target creatures controlled by the same player. That player sacrifices one of them.'
            : a.variant === 'sacrificeOneBounceOther'
              ? "Choose two target creatures controlled by the same player. That player sacrifices one of them and returns the other to its owner's hand."
              : "Choose two target creatures controlled by the same player. This spell deals 5 damage to one of them and the other can't block this turn.";
        case 'splitTheParty':
          return "Choose target player. Return half the creatures that player controls, rounded up, to their owners' hands.";
        case 'surviveOneDestroyRest':
          return a.variant === 'fortunateFew'
            ? "Choose a nonland permanent you don't control, then each other player chooses a nonland permanent they don't control that hasn't been chosen this way. Destroy all other nonland permanents."
            : 'Choose a creature at random, then destroy the rest.';
        case 'destroyLessPowerThanTarget':
          return 'Choose target creature you control. Destroy all other creatures with lesser power.';
        case 'destroyEqualToughnessTargets':
          return 'Choose any number of target creatures with equal toughness. Destroy them.';
        case 'destroyOneOfTargetsAtRandom':
          return 'Choose three target nonland permanents. Destroy one of them at random.';
        case 'delayedDeathReturn':
          return a.variant === 'reincarnation'
            ? "Choose target creature. When that creature dies this turn, return a creature card from its owner's graveyard to the battlefield under the control of that creature's owner."
            : a.variant === 'togetherForever'
              ? "Choose target creature with a counter on it. When it dies this turn, return it to its owner's hand."
              : 'Choose target creature. When it dies this turn, search your library for a creature card with lesser mana value, put it onto the battlefield tapped, then shuffle.';
        case 'putOnTopOrBottomOfLibrary':
          return `Choose ${targetText}. Its owner puts it on their choice of the top or bottom of their library.${a.topDamage !== undefined && a.topDamage > 0 ? ` If it's put on top, ${ctx.cardName} deals ${String(a.topDamage)} damage to its owner.` : ''}`;
        case 'energyPayTarget': {
          const syms = '{E}'.repeat(a.energyGain);
          if (a.effect === 'counterUnlessPayPerEnergy') {
            return `Choose ${targetText}. You get ${syms}, then you may pay any amount of {E}. Counter that spell unless its controller pays {1} for each {E} paid this way.`;
          }
          if (a.effect === 'reanimateExactMv') {
            return `Choose ${targetText}. You get ${syms}, then you may pay {E} equal to its mana value. If you do, return it to the battlefield.`;
          }
          return `Choose ${targetText}. You get ${syms}, then you may pay any amount of {E}. ${ctx.cardName} deals that much damage to that permanent.`;
        }
        case 'millThenTargetPayoff':
          if (a.payoff === 'plusOnePerCreatureInGraveyard') {
            return `Mill ${numberWord(a.millCount)} cards. Put a +1/+1 counter on ${targetText} for each creature card in your graveyard.`;
          }
          if (a.payoff === 'plusOnePerCreatureMilled') {
            return `Mill ${numberWord(a.millCount)} cards. Put a +1/+1 counter on ${targetText} for each creature card milled this way.`;
          }
          if (a.payoff === 'destroyIfMvAtMostGraveyard') {
            return `Mill ${numberWord(a.millCount)} cards. Destroy ${targetText} if its mana value is less than or equal to the number of cards in your graveyard.`;
          }
          return `Surveil ${String(a.millCount)}. Counter ${targetText} unless its controller pays {1} for each card in your graveyard.`;
        case 'revealTopDamageOrPump':
          return a.variant === 'judgeUnworthy'
            ? `Choose ${targetText}. Scry 3, then reveal the top card of your library. ${ctx.cardName} deals damage equal to that card's mana value to that creature.`
            : `Choose ${targetText}. Reveal cards from the top of your library until you reveal a nonland card. That creature gets +X/-X until end of turn, where X is that card's mana value.`;
        case 'returnGraveyardPutThisTurn': {
          const dest =
            a.destination === 'hand'
              ? 'to your hand'
              : a.destination === 'battlefieldTapped'
                ? 'to the battlefield tapped'
                : 'to the battlefield';
          return `Return ${targetText} put into a graveyard from the battlefield this turn ${dest}.${a.drawPerOpponent === true ? ' Draw a card for each opponent.' : ''}`;
        }
        case 'cosmicRebirth':
          return `Choose ${targetText}. If it has mana value ${String(a.maxMvForBattlefield)} or less, you may put it onto the battlefield. If you don't put it onto the battlefield, put it into your hand.`;
        case 'commandTheDreadhorde':
          return `Choose any number of target creature and/or planeswalker cards in graveyards. ${ctx.cardName} deals damage to you equal to the total mana value of those cards. Put them onto the battlefield under your control.`;
        case 'offeringPair':
          if (a.variant === 'sylvan') {
            return 'Choose an opponent. You and that player each create an X/X green Treefolk creature token and X 1/1 green Elf Warrior creature tokens.';
          }
          if (a.variant === 'benevolent') {
            return 'Choose an opponent. You and that player each create three 1/1 white Spirit creature tokens with flying, then each gain 2 life for each creature they control.';
          }
          if (a.variant === 'infernal') {
            return 'Choose an opponent. You and that player each sacrifice X creatures and draw X cards.';
          }
          return 'Choose an opponent. You and that player each draw three cards and untap all nonland permanents they control.';
        case 'choosePlayerAddMana':
          return `Choose a player. That player adds ${numberWord(a.amount)} mana of any color they choose.`;
        case 'turnabout':
          return 'Choose artifact, creature, or land. Tap all untapped permanents of the chosen type target player controls, or untap all tapped permanents of that type that player controls.';
        case 'tribalPackDealsPowerDamage':
          return `Each ${a.subtypes.join(' and ')} you control deals damage equal to its power to ${targetText}.`;
        case 'createTokensEqualToTargetControlledCount': {
          const colorWord = COLOR_WORDS[a.tokenColor];
          return `Create a number of ${String(a.tokenPower)}/${String(a.tokenToughness)} ${colorWord} ${a.tokenSubtypes.join(' ')} creature tokens equal to the number of ${a.countKind}s ${targetText} controls.`;
        }
        case 'willowduskCounters':
          return `Put a number of +1/+1 counters on ${targetText} equal to the amount of life you gained or lost this turn.`;
        case 'schemingSymmetry':
          return 'Choose two target players. Each of them searches their library for a card, then shuffles and puts that card on top.';
        case 'hauntTheNetwork':
          return 'Create two 1/1 colorless Thopter artifact creature tokens with flying. Target player loses X life and you gain X life, where X is the number of artifacts you control.';
        case 'fallOfKroog':
          return 'Destroy target land. Create a tapped Powerstone token.';
        case 'riftsweeper':
          return 'Choose target face-up exiled card. Its owner shuffles it into their library.';
        case 'livingLibrary':
          return 'Choose a card type. Reveal cards from the top of your library until you reveal a card of that type, put it into your hand, and put the rest on the bottom of your library in a random order.';
        case 'expelTheUnworthy':
          return `Exile ${targetText}.`;
        case 'eaglesBounceAndDelayedTokens':
          return "Return target creature to its owner's hand. At the beginning of the next end step, create two 1/1 white Bird creature tokens with flying.";
        case 'tapAndConditionalStunOrFreeze':
          return a.variant === 'celestialRegulator'
            ? 'Choose target creature or planeswalker. Tap it. If you control a creature with a counter on it, put a stun counter on that permanent.'
            : "Tap target creature. It doesn't untap during its controller's next untap step.";
        case 'thoughtStalkerDiscard':
          return 'Target opponent discards a card. If an opponent lost life this turn, instead look at their hand and choose a nonland card from it; that player discards that card.';
        case 'reptilianRecruiterSteal':
          return `Gain control of ${targetText} until end of turn. Untap it. It gains haste until end of turn.`;
        case 'glamerGifterSetPt':
          return `Choose ${targetText}. Until end of turn, it has base power and toughness 4/4.`;
        case 'showstoppingSurprise':
          return 'Choose target creature you control. Turn it face up if it is face down. Then it deals damage equal to its power to each other creature.';
        case 'sewersOfEstark':
          return "Choose target creature. If it's attacking, it can't be blocked this turn. If it's blocking, prevent all combat damage that would be dealt this combat by it and each creature it's blocking.";
        case 'boreasCharger':
          return 'Choose an opponent who controls more lands than you. Search your library for a number of Plains cards up to the difference, reveal them, put one onto the battlefield tapped and the rest into your hand, then shuffle.';
        case 'elsewhereFlask':
          return 'Choose a basic land type. Each land you control becomes that type until end of turn.';
        case 'putShieldCounter':
          return 'Put a shield counter on a creature you control.';
        case 'goadTargetCreature':
          return `Goad ${targetText}.`;
        case 'putLandFromHandOntoBattlefieldTapped':
          return 'You may put a land card from your hand onto the battlefield tapped.';
        case 'moveAllCountersBetweenTwoTargets':
          return 'Move all counters from one target permanent onto another target permanent.';
        case 'removeAllCountersDrawForEach':
          return `Remove all counters from ${targetText}. Draw a card for each counter removed this way.`;
        case 'wheelMayDiscardDrawFive':
          return 'Each player may discard their hand and draw five cards.';
        case 'grantFlashbackToGraveyardInstantsSorceries':
          return 'Each instant and sorcery card in your graveyard gains flashback until end of turn. The flashback cost is equal to its mana cost.';
        case 'opponentChoosesCreatureYouGainControl':
          return 'Target opponent chooses a creature they control. You gain control of that creature.';
        case 'doubleCountersOnTargetOrSelf':
          return `Double the number of counters on ${targetText}.`;
        case 'returnPermanentCardFromGraveyardToHandOrTop':
          return a.toTop === true
            ? `Put ${targetText} on top of your library.`
            : `Return ${targetText} to your hand.`;
        case 'damageEqualToControlledCreatures':
          return `${ctx.cardName} deals damage to ${targetText} equal to the number of creatures you control.`;
        case 'damageEqualToControlledLands':
          return `${ctx.cardName} deals damage to ${targetText} equal to the number of lands you control.`;
        case 'millThreeReturnLandFromGraveyardToHand':
          return 'Mill three cards, then you may return a land card from your graveyard to your hand.';
        case 'discardUpToXDrawThatMany':
          return 'Discard up to X cards, then draw that many cards.';
        case 'exileTargetPlayerTopPlayAnyColor':
          return "Exile the top card of that player's library. Until end of turn, you may cast that card and you may spend mana as though it were mana of any color to cast that spell.";
        case 'drawCardAndLoseLife':
          return `Target player draws a card and loses ${String(a.lifeLoss)} life.`;
        case 'counterUnlessPayGeneric':
          return `Counter target spell unless its controller pays {${String(a.generic)}}.`;
        case 'teamGainLifelinkIndestructibleProtColors':
          return 'Creatures you control gain lifelink, indestructible, and protection from all colors until end of turn.';
        case 'returnLandFromGraveyardTapped':
          return 'Return target land card from your graveyard to the battlefield tapped.';
        case 'returnCreatureFromGraveyardTapped':
          return 'Return target creature card from your graveyard to the battlefield tapped.';
        case 'blinkAnotherAtEndStep':
          return 'Exile another target creature you own. Return it to the battlefield under your control at the beginning of the next end step.';
        case 'removeUpToNCounters':
          return `Remove up to ${numberWord(a.count)} counters from ${targetText}.`;
        case 'clarionUltimatum':
          return 'Choose five permanents you control. For each of those permanents, you may search your library for a card with the same name as that permanent. Put those cards onto the battlefield tapped, then shuffle.';
        case 'orderOfSuccession':
          return 'Choose left or right. Starting with you and proceeding in the chosen direction, each player chooses a creature controlled by the next player in that direction. Each player gains control of the creature they chose.';
        case 'territorialHellkite':
          return "Choose an opponent at random that this creature didn't attack during your last combat. This creature attacks that player this combat if able. If you can't choose an opponent this way, tap this creature.";
        case 'sparkshaperVisionary':
          return 'Choose any number of target planeswalkers you control. Until end of turn, they become 3/3 blue Bird creatures with flying, hexproof, and "Whenever this creature deals combat damage to a player, scry 1."';
        case 'cruelEntertainment':
          return "Choose target player and another target player. The first player controls the second player during the second player's next turn, and the second player controls the first player during the first player's next turn.";
        case 'mimeofacture':
          return 'Choose target permanent an opponent controls. Search their library for a card with the same name and put it onto the battlefield under your control, then that player shuffles.';
        case 'museVesselExile':
          return 'Target player exiles a card from their hand.';
        case 'museVesselPlay':
          return 'Choose a card exiled with this artifact. You may play that card this turn.';
        case 'putPlusOneCounterAndGainKeywords':
          return `Put a +1/+1 counter on ${targetText}. It gains ${a.keywords.join(' and ')} until end of turn.`;
        case 'phaseOutPermanent':
          return `${targetText[0]!.toUpperCase()}${targetText.slice(1)} phases out.`;
        case 'preventNextLandDestruction':
          return 'The next time a land you control would be destroyed this turn, regenerate it instead.';
        case 'drawIfControlPermanentWithCounter':
          return 'If you control a permanent with a counter on it, draw a card.';
        case 'plusOnePerCreatureLeftBattlefield':
          return `Put a +1/+1 counter on ${targetText} for each creature that left the battlefield this turn.`;
        case 'exileSelfReturnUnderOpponentControl':
          return "Exile this permanent, then return it to the battlefield under target opponent's control.";
        case 'blinkSelfTapped':
          return "Exile this permanent, then return it to the battlefield tapped under its owner's control.";
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [
        'noTarget',
        'anyTarget',
        'targetCreature',
        'targetCreatureYouControl',
        'targetCreatureOpponentControls',
        'targetCreatureYouDontControl',
        'targetPermanent',
        'targetPermanentYouControl',
        'targetPermanentOpponentControls',
        'targetPermanentYouDontControl',
        'targetPermanentYouOwn',
        'targetPermanentTriggeringPlayerControls',
        'targetPlayer',
        'targetOpponent',
        'targetCardInYourGraveyard',
        'targetCardInAGraveyard',
        'targetCardInOpponentsGraveyard',
        'targetExiledCardYouOwn',
      ],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
    listings: { targetCount: true, anyNumberTarget: true },
  }),

  // 15. Remaining removal.exile and removal.destroy CR-faithful patterns
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto27aRemoval'),
      action: z.enum(['destroy', 'exile']),
      target: TargetSpecSchema,
      noRegenerate: z.literal(true).optional(),
      rule: z.discriminatedUnion('kind', [
        z.strictObject({
          kind: z.literal('blockedOrWasBlockedByFilter'),
          subtype: z.string().regex(SUBTYPE_PATTERN).optional(),
          legendary: z.literal(true).optional(),
        }),
        z.strictObject({ kind: z.literal('delayedEndOfCombatDestroyCombatPartners') }),
        z.strictObject({ kind: z.literal('exileOwnedOrControlledAndDelayedDraw') }),
        z.strictObject({ kind: z.literal('exileAttackingUnlessPayX') }),
        z.strictObject({
          kind: z.literal('exileGraveyardCardWithRider'),
          rider: z.enum([
            'populate',
            'humanTokenIfCreature',
            'oilCounterOnSource',
            'plusOneCounterOnSource',
            'nightmareCopyToken',
            'castCopyWithoutPayingManaCost',
            'none',
          ]),
        }),
        z.strictObject({
          kind: z.literal('exileTargetSpell'),
          rider: z.enum(['spellQueller', 'ashioksErasure', 'smirkingSpelljacker', 'shellOfLastKappa']),
        }),
        z.strictObject({ kind: z.literal('exileCreaturePowerAtMostRevealed') }),
        z.strictObject({
          kind: z.literal('exileCreatureMvOrCorrupted'),
          maxMv: z.int().min(1).max(10),
          poisonThreshold: z.int().min(1).max(10),
        }),
        z.strictObject({ kind: z.literal('exileNonlandAndTopPlayable') }),
        z.strictObject({
          kind: z.literal('removeCreatureOrSpacecraft'),
          basicLandToHand: z.literal(true).optional(),
        }),
        z.strictObject({ kind: z.literal('grandTourCycle') }),
        z.strictObject({
          kind: z.literal('destroyConditionalOnState'),
          condition: z.enum([
            'hasShadow',
            'hasBountyCounter',
            'isChosenColor',
            'isColored',
            'isNotEnchanted',
            'enteredSinceLastTurnEnded',
            'mostCommonColor',
            'mvEqualsUnspentMana',
            'isTapped',
            'isSnowOrProducesColorless',
            'isLandCreatureOrNonbasicLand',
            'greatestPowerAmongOpponents',
            'noncreatureNonlandMvAtMost',
            'hasNonManaActivatedAbility',
            'nonblackAttacking',
          ]),
          maxMv: z.int().min(0).max(10).optional(),
        }),
        z.strictObject({ kind: z.literal('diaochanTwoCreatures') }),
        z.strictObject({ kind: z.literal('bladegriffOpponentChoiceDestroy') }),
        z.strictObject({ kind: z.literal('volcanicOfferingLands') }),
        z.strictObject({ kind: z.literal('exileUntilTargetEnchantmentLeaves') }),
        z.strictObject({ kind: z.literal('exileNonlandIfLifeAboveStarting'), delta: z.int().min(1).max(20) }),
        z.strictObject({ kind: z.literal('exileEnchantmentTappedArtifactOrTappedCreature') }),
        z.strictObject({ kind: z.literal('putBountyCounterOnTarget') }),
      ]),
    }),
    render: (effect, ctx) => {
      const verb = effect.action === 'destroy' ? 'Destroy' : 'Exile';
      const noRegen = effect.noRegenerate === true ? " It can't be regenerated." : '';
      const targetText = ctx.who(effect.target);
      const r = effect.rule;
      switch (r.kind) {
        case 'blockedOrWasBlockedByFilter': {
          const whoBlocked =
            r.legendary === true
              ? 'a legendary creature'
              : r.subtype !== undefined
                ? `${/^[aeiou]/iu.test(r.subtype) ? 'an' : 'a'} ${r.subtype}`
                : 'a creature';
          return `${verb} target creature that blocked or was blocked by ${whoBlocked} this turn.${noRegen}`;
        }
        case 'delayedEndOfCombatDestroyCombatPartners':
          return 'Destroy all creatures that blocked or were blocked by target creature at end of combat.';
        case 'exileOwnedOrControlledAndDelayedDraw':
          return "Exile target permanent you own or control. Draw a card at the beginning of the next turn's upkeep.";
        case 'exileAttackingUnlessPayX':
          return 'Exile target attacking creature unless its controller pays {X}.';
        case 'exileGraveyardCardWithRider': {
          const riders: Record<typeof r.rider, string> = {
            populate: ' Populate.',
            humanTokenIfCreature: ' If it was a creature card, create a 1/1 white Human creature token.',
            oilCounterOnSource: ' Put an oil counter on this creature.',
            plusOneCounterOnSource: ' Put a +1/+1 counter on this creature.',
            nightmareCopyToken:
              " Create a token that's a copy of it, except it's a Nightmare in addition to its other types.",
            castCopyWithoutPayingManaCost:
              ' Copy it, and you may cast the copy without paying its mana cost.',
            none: '',
          };
          return `Exile ${targetText}.${riders[r.rider]}`;
        }
        case 'exileTargetSpell': {
          if (r.rider === 'spellQueller') {
            return "Exile target spell with mana value 4 or less. When this creature leaves the battlefield, the exiled card's owner may cast it without paying its mana cost.";
          }
          if (r.rider === 'ashioksErasure') {
            return "Exile target spell. Your opponents can't cast spells with the same name as the exiled card.";
          }
          if (r.rider === 'smirkingSpelljacker') {
            return 'Exile target spell. You may cast that card without paying its mana cost for as long as it remains exiled.';
          }
          return 'Exile target instant or sorcery spell that targets you. You may cast a copy of it without paying its mana cost.';
        }
        case 'exileCreaturePowerAtMostRevealed':
          return "Exile target creature if its power is less than or equal to the revealed card's power.";
        case 'exileCreatureMvOrCorrupted':
          return `Exile target creature with mana value ${String(r.maxMv)} or less. Corrupted — Exile that creature instead if its controller has ${String(r.poisonThreshold)} or more poison counters.`;
        case 'exileNonlandAndTopPlayable':
          return `Exile ${targetText} and the top card of your library. You may play the exiled library card this turn.`;
        case 'removeCreatureOrSpacecraft':
          return `${verb} target creature or Spacecraft.${r.basicLandToHand === true ? ' Its controller may search their library for a basic land card, reveal it, put it into their hand, then shuffle.' : ''}${noRegen}`;
        case 'grandTourCycle':
          return `${verb} ${targetText}. You may cycle a card.${noRegen}`;
        case 'destroyConditionalOnState': {
          const condText: Record<typeof r.condition, string> = {
            hasShadow: 'target creature with shadow',
            hasBountyCounter: 'target creature with a bounty counter on it',
            isChosenColor: 'target permanent of the chosen color',
            isColored: 'target colored permanent',
            isNotEnchanted: "target creature that isn't enchanted",
            enteredSinceLastTurnEnded: 'target creature that entered since your last turn ended',
            mostCommonColor: 'target creature of the most common color among creatures',
            mvEqualsUnspentMana:
              'target artifact with mana value equal to the amount of unspent mana you have',
            isTapped: 'target tapped creature',
            isSnowOrProducesColorless: 'target snow permanent or land that could produce {C}',
            isLandCreatureOrNonbasicLand: 'target nonbasic land or land creature',
            greatestPowerAmongOpponents:
              'target creature with the greatest power among creatures your opponents control',
            noncreatureNonlandMvAtMost: `target noncreature, nonland permanent with mana value ${String(r.maxMv ?? 3)} or less`,
            hasNonManaActivatedAbility:
              "target permanent with an activated ability that isn't a mana ability",
            nonblackAttacking: 'target nonblack attacking creature',
          };
          return `${verb} ${condText[r.condition]}.${noRegen}`;
        }
        case 'diaochanTwoCreatures':
          return "Destroy target creature of your choice, then destroy target creature of an opponent's choice.";
        case 'bladegriffOpponentChoiceDestroy':
          return 'Choose target nonland permanent an opponent controls. Another opponent chooses whether to destroy it.';
        case 'volcanicOfferingLands':
          return "Destroy target nonbasic land you don't control and target nonbasic land of an opponent's choice you don't control.";
        case 'exileUntilTargetEnchantmentLeaves':
          return `Exile ${targetText} until target enchantment leaves the battlefield.`;
        case 'exileNonlandIfLifeAboveStarting':
          return `Exile ${targetText} if your life total is at least ${String(r.delta)} greater than your starting life total.`;
        case 'exileEnchantmentTappedArtifactOrTappedCreature':
          return 'Exile target enchantment, tapped artifact, or tapped creature.';
        case 'putBountyCounterOnTarget':
          return `Put a bounty counter on ${targetText}.`;
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [
        'noTarget',
        'targetCreature',
        'targetCreatureYouControl',
        'targetCreatureOpponentControls',
        'targetCreatureYouDontControl',
        'targetPermanent',
        'targetPermanentYouControl',
        'targetPermanentOpponentControls',
        'targetPermanentYouDontControl',
        'targetPermanentYouOwn',
        'targetArtifactOrEnchantment',
        'targetCardInAGraveyard',
        'targetCardInYourGraveyard',
        'targetCardInOpponentsGraveyard',
      ],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
    listings: { targetCount: true, anyNumberTarget: true },
  }),
] as const;
