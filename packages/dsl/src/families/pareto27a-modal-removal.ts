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
    render: (effect) => `Execute modal choice action (${effect.action.kind}).`,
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
    render: (effect) => {
      const verb = effect.action === 'destroy' ? 'Destroy' : 'Exile';
      const noRegen = effect.noRegenerate === true ? " It can't be regenerated." : '';
      return `${verb} target (${effect.rule.kind}).${noRegen}`;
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
