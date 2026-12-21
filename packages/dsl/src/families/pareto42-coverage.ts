/**
 * Pareto 42 Global Coverage Expansion — CR-faithful compact DSL effect families:
 * 1. `pareto42KeywordAndBoardAction`: Ravenous, Enduring, Fading upkeep tap,
 *    combat/token/subtype damage prevention, Extort/Riot/Exalted grants,
 *    static/ETB resource locks, Riot Control, Legion's Initiative, Omnath,
 *    Blood Baron, Blood Scrivener, Notion Thief, Goldspan Dragon, Progenitor's
 *    Icon, and Shark Typhoon cycling token.
 * 2. `pareto42SpellAndRemovalAction`: General Storm cast-copy payloads,
 *    Join forces, Flip-a-coin effects, Look-top library selection, Lim-Dul's
 *    Vault, Reveal-hand discard/exile, No-regeneration destroy riders, Gaze of
 *    Granite, Debt to the Deathless, Render Silent, Restore the Peace, Punish
 *    the Enemy, Mutant's Prey, Showstopper, Council's Judgment, Prismatic
 *    Ending, Dark Salvation, Empty the Laboratory, Ghouls' Night Out, and
 *    Malicious Affliction.
 * 3. `pareto42CreatureAndTriggerAction`: Smelt-Ward Gatekeepers, Scab-Clan
 *    Giant, Goblin Test Pilot, Apex Altisaur, Dinosaur Egg, Rampaging
 *    Brontodon, Archon of Cruelty, Yawgmoth, Venerated Loxodon, Fblthp, Fallen
 *    Shinobi, Gempalm/Basri cycling triggers, Yidaro, Tamiyo transform trigger,
 *    Diregraf Colossus, Death Baron, Prowling Geistcatcher, Shadow Kin, and
 *    Enduring Innocence enter trigger.
 */
import { z } from 'zod';
import { formatManaCost } from '../mana';
import { TargetSpecSchema } from '../targets';
import { articleForWord, numberWord } from '../text-util';
import { ColorSchema, GrantableKeywordSchema, SUBTYPE_PATTERN } from '../vocabulary';
import { defineEffectKind } from './family';

const COLOR_WORDS = {
  W: 'white',
  U: 'blue',
  B: 'black',
  R: 'red',
  G: 'green',
} as const;

const noParams = () => [];

const PARETO42_HAND_TARGETS = [
  'noTarget',
  'targetCreature',
  'targetCreatureYouControl',
  'targetCreatureYouDontControl',
  'targetPermanent',
  'targetPlayer',
  'targetOpponent',
  'targetPlayerOrPlaneswalker',
  'targetCardInYourGraveyard',
] as const;

const manaCountTuple = z.strictObject({
  generic: z.int().min(0).max(20),
  W: z.int().min(0).max(20),
  U: z.int().min(0).max(20),
  B: z.int().min(0).max(20),
  R: z.int().min(0).max(20),
  G: z.int().min(0).max(20),
  hasX: z.boolean(),
});

export const pareto42CoverageFamily = [
  /** 1. Keyword, static/prevention, and board-level resource/trigger effects. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto42KeywordAndBoardAction'),
      mode: z.enum([
        'ravenousEnter',
        'enduringReturnAsEnchantment',
        'fadingTapEachUpkeep',
        'preventDamageToControlledTokens',
        'preventAllBut1DamageToControlledSubtype',
        'preventCombatDamageByTargetCreature',
        'grantExtortToOtherCreatures',
        'grantRiotToNontokenCreatures',
        'grantExaltedToOtherCreatures',
        'conditionalLandAttackBlock',
        'bloodBaronBonus',
        'extraDrawSkipAndDrawInstead',
        'emptyHandDrawTwoLoseOne',
        'goldspanDoubleTreasureMana',
        'monocoloredCantBlockThisTurn',
        'opponentsCantCastNoncreatureThisTurn',
        'gainLifeOppCreaturesAndPreventDamage',
        'legionsInitiativeExileReturn',
        'progenitorIconFlash',
        'omnathLandfallCount',
        'createSharkTokenX',
        'untilNextTurnAttackerMinusOneZero',
        'returnInstantOrSorceryIfGreenAddAnyMana',
        'drawHalfLibraryAndNoMaxHandEmblem',
      ]),
      amount: z.int().min(1).max(20).optional(),
      subtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      target: TargetSpecSchema.optional(),
      sourceNoun: z.enum(['creature', 'enchantment', 'artifact', 'permanent']).optional(),
      printedReminder: z.literal(true).optional(),
    }),
    render: (effect) => {
      switch (effect.mode) {
        case 'ravenousEnter':
          return 'Ravenous (This creature enters with X +1/+1 counters on it. If X is 5 or more, draw a card when it enters.)';
        case 'enduringReturnAsEnchantment':
          return "If it was a creature, return it to the battlefield under its owner's control. It's an enchantment. (It's not a creature.)";
        case 'fadingTapEachUpkeep':
          return `At the beginning of each player's upkeep, that player taps an untapped artifact, creature, or land they control for each fade counter on this ${effect.sourceNoun ?? 'artifact'}.`;
        case 'preventDamageToControlledTokens':
          return 'Prevent all damage that would be dealt to creature tokens you control.';
        case 'preventAllBut1DamageToControlledSubtype':
          return `If a source would deal damage to another ${effect.subtype ?? 'Dinosaur'} you control, prevent all but 1 of that damage.`;
        case 'preventCombatDamageByTargetCreature':
          return 'Prevent all combat damage that would be dealt by target creature this turn.';
        case 'grantExtortToOtherCreatures':
          return 'Other creatures you control have extort. (If a creature has multiple instances of extort, each triggers separately.)';
        case 'grantRiotToNontokenCreatures':
          return 'Nontoken creatures you control have riot. (They enter with your choice of a +1/+1 counter or haste.)';
        case 'grantExaltedToOtherCreatures':
          return 'Other creatures you control have exalted. (If a creature has multiple instances of exalted, each triggers separately.)';
        case 'conditionalLandAttackBlock':
          return `This creature can't attack or block unless you control ${numberWord(effect.amount ?? 7)} or more lands.`;
        case 'bloodBaronBonus':
          return 'As long as you have 30 or more life and an opponent has 10 or less life, this creature gets +6/+6 and has flying.';
        case 'extraDrawSkipAndDrawInstead':
          return 'If an opponent would draw a card except the first one they draw in each of their draw steps, instead that player skips that draw and you draw a card.';
        case 'emptyHandDrawTwoLoseOne':
          return 'If you would draw a card while you have no cards in hand, instead you draw two cards and you lose 1 life.';
        case 'goldspanDoubleTreasureMana':
          return 'Treasures you control have "{T}, Sacrifice this artifact: Add two mana of any one color."';
        case 'monocoloredCantBlockThisTurn':
          return "Monocolored creatures can't block this turn.";
        case 'opponentsCantCastNoncreatureThisTurn':
          return "Your opponents can't cast noncreature spells this turn.";
        case 'gainLifeOppCreaturesAndPreventDamage':
          return 'You gain 1 life for each creature your opponents control. Prevent all damage that would be dealt to you this turn.';
        case 'legionsInitiativeExileReturn':
          return "Exile all creatures you control. At the beginning of the next combat, return those cards to the battlefield under their owner's control and those creatures gain haste until end of turn.";
        case 'progenitorIconFlash':
          return 'The next spell of the chosen type you cast this turn can be cast as though it had flash.';
        case 'omnathLandfallCount':
          return "You gain 4 life if this is the first time this ability has resolved this turn. If it is the second time, add {R}{G}{W}{U}. If it is the third time, this creature deals 4 damage to each opponent and each planeswalker you don't control.";
        case 'createSharkTokenX':
          return 'Create an X/X blue Shark creature token with flying.';
        case 'untilNextTurnAttackerMinusOneZero':
          return 'Until your next turn, whenever a creature attacks you or a planeswalker you control, it gets -1/-0 until end of turn.';
        case 'returnInstantOrSorceryIfGreenAddAnyMana':
          return "Return target instant or sorcery card from your graveyard to your hand. If it's a green card, add one mana of any color.";
        case 'drawHalfLibraryAndNoMaxHandEmblem':
          return 'Draw cards equal to half the number of cards in your library, rounded up. You get an emblem with "You have no maximum hand size."';
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: PARETO42_HAND_TARGETS,
      checkParams: noParams,
    },
    listings: { targetCount: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** 2. Storm, Join forces, Coin flip, Library/Hand selection, Destruction riders, and Spell resolutions. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto42SpellAndRemovalAction'),
      mode: z.enum([
        'stormPayload',
        'joinForcesAction',
        'flipCoinAction',
        'lookTopSelect',
        'limDulsVault',
        'revealHandChoose',
        'destroyAllNonlandMvLeqX',
        'destroyNoRegenSweep',
        'destroyTargetNoRegen',
        'destroyAndControllerToken',
        'destroyNoRegenAndCreateXTokens',
        'destroyNoRegenAndDamageTargetPowerOrMv',
        'eachOpponentLoses2XGainTotal',
        'counterSpellAndControllerCantCast',
        'returnEachCreatureThatDealtDamage',
        'dealDamagePlayerOrPwAndCreature',
        'fightTargetWithPlusCounter',
        'grantControlledCreaturesDiesDamage',
        'councilJudgmentVoteExile',
        'prismaticEndingConvergeExile',
        'morbidCopySelfSpell',
        'darkSalvationZombies',
        'emptyLaboratoryZombies',
        'ghoulsNightOut',
        'spellPumpKeywordAndCounters',
        'spellTapAndPutCounters',
      ]),
      stormOp: z
        .enum([
          'destroyLand',
          'gainLife',
          'millCards',
          'sacAttackingCreature',
          'counterSpellUnless',
          'returnGyCreatureToHand',
          'bouncePermanent',
          'searchBasicLandToHand',
          'searchDragonToBf',
          'createDragonElemental',
          'proliferate',
          'pumpTargetCreature',
          'createSelfTokenCopy',
        ])
        .optional(),
      joinKind: z.enum(['draw', 'lands', 'tokens', 'mill', 'pump']).optional(),
      flipKind: z
        .enum([
          'extraTurn',
          'destroyNonlands',
          'moltenSentry',
          'createTreasures',
          'damagePlayersOrSelf',
          'sacrificeSelfOrDamageOpp',
          'exileEqualPower',
          'counterOrCopy',
        ])
        .optional(),
      lookMode: z
        .enum([
          'handRestBottom',
          'handRestBottomRandom',
          'handRestTop',
          'handRestGraveyard',
          'creatureHandRestBottomRandom',
          'noncreatureIfMoreRestBottom',
          'exilePlotRestHand',
          'revealUpTo2LandTapCreatureHandRestBottomRandom',
          'bfOrHandRestBottomRandom',
          'opponentTopOrder',
          'petalsPutBottomOrDraw',
          'discerningTasteMillGainLife',
          'discoverImpossibleExileFreeCast',
          'expandSphereLandsProliferate',
          'bothLookTopThreeOrder',
        ])
        .optional(),
      sweepFilter: z
        .enum([
          'creatures',
          'nonlandPermanents',
          'artifactsCreaturesAndLands',
          'creaturesPower4OrGreater',
          'nonartifactNonblackCreatures',
        ])
        .optional(),
      handFilter: z
        .enum(['nonland', 'spiritOrArcane', 'greenOrWhiteCreature', 'nonlandMvLeqX', 'creatureOrArtifact'])
        .optional(),
      handDest: z.enum(['discard', 'exile']).optional(),
      gainToughnessLife: z.literal(true).optional(),
      kickerRedDamagePower: z.literal(true).optional(),
      untapLandsUpTo: z.int().min(1).max(10).optional(),
      damageSource: z.enum(['power', 'manaValue']).optional(),
      alsoExileTopTwoPlayOneNextTurn: z.literal(true).optional(),
      printedReminder: z.literal(true).optional(),
      target: TargetSpecSchema.optional(),
      secondTarget: TargetSpecSchema.optional(),
      amount: z.int().min(1).max(20).optional(),
      keepAmount: z.int().min(1).max(5).optional(),
      power: z.int().min(-10).max(20).optional(),
      toughness: z.int().min(-10).max(20).optional(),
      color: ColorSchema.optional(),
      subtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      keywords: z.array(GrantableKeywordSchema).max(4).optional(),
      mana: manaCountTuple.optional(),
      noRegenerate: z.literal(true).optional(),
      nonblackOnly: z.literal(true).optional(),
      nonlandOnly: z.literal(true).optional(),
      may: z.literal(true).optional(),
      alsoSameNameExile: z.literal(true).optional(),
      alsoScry: z.int().min(1).max(5).optional(),
      counterKind: z.string().min(1).max(30).optional(),
      copiesBecomeTokens: z.literal(true).optional(),
    }),
    render: (effect, ctx) => {
      const n = effect.amount ?? 1;
      switch (effect.mode) {
        case 'stormPayload': {
          const stormLine = effect.copiesBecomeTokens
            ? 'Storm (When you cast this spell, copy it for each spell cast before it this turn. Copies become tokens.)'
            : 'Storm (When you cast this spell, copy it for each spell cast before it this turn.)';
          switch (effect.stormOp) {
            case 'destroyLand':
              return `Destroy target land.\n${stormLine}`;
            case 'gainLife':
              return `You gain ${String(n)} life.\n${stormLine}`;
            case 'millCards':
              return `Target player mills ${numberWord(n)} cards.\n${stormLine}`;
            case 'sacAttackingCreature':
              return `Target player sacrifices an attacking creature of their choice.\n${stormLine}`;
            case 'counterSpellUnless':
              return `Counter target spell unless its controller pays ${effect.mana ? formatManaCost(effect.mana) : `{${String(n)}}`}.\n${stormLine}`;
            case 'returnGyCreatureToHand':
              return `Return target creature card from your graveyard to your hand.\n${stormLine}`;
            case 'bouncePermanent':
              return `Return target permanent to its owner's hand.\n${stormLine}`;
            case 'searchBasicLandToHand':
              return `Search your library for a basic land card, reveal that card, put it into your hand, then shuffle.\n${stormLine}`;
            case 'searchDragonToBf':
              return `Search your library for a ${effect.subtype ?? 'Dragon'} permanent card, put it onto the battlefield, then shuffle.\n${stormLine}`;
            case 'createDragonElemental':
              return `Create a ${String(effect.power ?? 4)}/${String(effect.toughness ?? 4)} red Dragon Elemental creature token with flying and prowess.\n${stormLine}`;
            case 'proliferate':
              return `Proliferate.\n${stormLine}`;
            case 'pumpTargetCreature':
              return `Target creature gets +${String(effect.power ?? 1)}/+${String(effect.toughness ?? 2)} until end of turn.\n${stormLine}`;
            case 'createSelfTokenCopy':
              return stormLine;
            default:
              return stormLine;
          }
        }
        case 'joinForcesAction': {
          switch (effect.joinKind) {
            case 'draw':
              return 'Join forces — Starting with you, each player may pay any amount of mana. Each player draws X cards, where X is the total amount of mana paid this way.';
            case 'lands':
              return 'Join forces — Starting with you, each player may pay any amount of mana. Each player may search their library for up to X basic land cards, where X is the total amount of mana paid this way, put them onto the battlefield tapped, then shuffle.';
            case 'tokens':
              return 'Join forces — Starting with you, each player may pay any amount of mana. Each player creates X 1/1 white Soldier creature tokens, where X is the total amount of mana paid this way.';
            case 'mill':
              return 'Join forces — Starting with you, each player may pay any amount of mana. Each player mills X cards, where X is the total amount of mana paid this way.';
            case 'pump':
            default:
              return 'Join forces — Starting with you, each player starting with you may pay any amount of mana. This creature gets +X/+0 until end of turn, where X is the total amount of mana paid this way.';
          }
        }
        case 'flipCoinAction': {
          switch (effect.flipKind) {
            case 'extraTurn':
              return 'Flip a coin. If you win the flip, take an extra turn after this one.';
            case 'destroyNonlands':
              return 'Flip a coin. If you win the flip, destroy all nonland permanents.';
            case 'moltenSentry':
              return 'As this creature enters, flip a coin. If the coin comes up heads, this creature enters as a 5/2 creature with haste. If it comes up tails, this creature enters as a 2/5 creature with defender.';
            case 'createTreasures':
              return 'Flip a coin. If you win the flip, create two Treasure tokens.';
            case 'damagePlayersOrSelf':
              return 'Flip a coin. If you win the flip, this artifact deals damage equal to the number of creatures your opponents control to each opponent. Otherwise, it deals that much damage to you.';
            case 'sacrificeSelfOrDamageOpp':
              return "Flip a coin. If you win the flip, sacrifice this permanent and it deals 2 damage to target opponent. Otherwise, return it to its owner's hand.";
            case 'exileEqualPower':
              return 'Each player chooses a creature they control, then flips a coin until a winner is determined and sacrifices all other creatures.';
            case 'counterOrCopy':
            default:
              return 'Flip a coin. If it comes up heads, counter target instant or sorcery spell. If it comes up tails, copy that spell and you may choose new targets for the copy.';
          }
        }
        case 'lookTopSelect': {
          const countWord = numberWord(n);
          const keepWord = numberWord(effect.keepAmount ?? 1);
          switch (effect.lookMode) {
            case 'handRestBottomRandom':
              return `Look at the top ${countWord} cards of your library. Put ${keepWord} of them into your hand and the rest on the bottom of your library in a random order.`;
            case 'handRestTop':
              return `Look at the top ${countWord} cards of your library. Put ${keepWord} of them into your hand and the rest on top of your library in any order.`;
            case 'handRestGraveyard':
              return `Look at the top ${countWord} cards of your library. Put ${keepWord} of them into your hand and the rest into your graveyard.`;
            case 'creatureHandRestBottomRandom':
              return `Look at the top ${countWord} cards of your library. You may reveal a creature card from among them and put it into your hand. Put the rest on the bottom of your library in a random order.`;
            case 'noncreatureIfMoreRestBottom':
              return `Look at the top ${countWord} cards of your library. If you control more creatures than each other player, put two of those cards into your hand. Otherwise, put one of them into your hand. Then put the rest on the bottom of your library in any order.`;
            case 'exilePlotRestHand':
              return `Look at the top ${countWord} cards of your library. You may exile a nonland card from among them. If you do, it becomes plotted. Put the rest into your hand.`;
            case 'revealUpTo2LandTapCreatureHandRestBottomRandom':
              return `Look at the top ${countWord} cards of your library. You may reveal up to two creature and/or land cards from among them, then put the rest on the bottom of your library in a random order. Put all land cards revealed this way onto the battlefield tapped and put all creature cards revealed this way into your hand.`;
            case 'bfOrHandRestBottomRandom':
              return `Look at the top ${countWord} cards of your library. You may put a creature card from among them onto the battlefield. Put the rest on the bottom of your library in a random order.`;
            case 'opponentTopOrder':
              return `Look at the top ${countWord} cards of target opponent's library, then put them back in any order.`;
            case 'petalsPutBottomOrDraw':
              return `Look at the top ${countWord} cards of your library. You may put those cards on the bottom of your library in any order. If you do, return ${ctx.cardName} to its owner's hand. Otherwise, draw three cards.`;
            case 'discerningTasteMillGainLife':
              return `Look at the top ${countWord} cards of your library. Put one of them into your hand and the rest into your graveyard. You gain life equal to the greatest power among creature cards put into your graveyard this way.`;
            case 'discoverImpossibleExileFreeCast':
              return `Look at the top ${countWord} cards of your library. Exile one of them face down and put the rest on the bottom of your library in a random order. You may cast the exiled card without paying its mana cost if it's an instant spell with mana value 2 or less. If you don't, put that card into your hand.`;
            case 'expandSphereLandsProliferate':
              return `Look at the top ${countWord} cards of your library. Put up to two land cards from among them onto the battlefield tapped and the rest on the bottom of your library in a random order. If you put fewer than two lands onto the battlefield this way, proliferate a number of times equal to the difference.`;
            case 'bothLookTopThreeOrder':
              return `Look at the top ${countWord} cards of target opponent's library, then put them back in any order. That player looks at the top ${countWord} cards of your library, then puts them back in any order.`;
            case 'handRestBottom':
            default:
              return `Look at the top ${countWord} cards of your library. Put ${keepWord} of them into your hand and the rest on the bottom of your library in any order.`;
          }
        }
        case 'limDulsVault':
          return 'Look at the top five cards of your library. As many times as you choose, you may pay 1 life, put those cards on the bottom of your library in any order, then look at the top five cards of your library. Then shuffle and put the last cards you looked at this way on top in any order.';
        case 'revealHandChoose': {
          const cardPhrase =
            effect.handFilter === 'spiritOrArcane'
              ? 'a Spirit or Arcane card'
              : effect.handFilter === 'greenOrWhiteCreature'
                ? 'a green or white creature card'
                : effect.handFilter === 'creatureOrArtifact'
                  ? 'a creature or artifact card'
                  : effect.handFilter === 'nonlandMvLeqX'
                    ? 'a nonland card with mana value X or less'
                    : effect.alsoSameNameExile
                      ? 'up to X nonland cards'
                      : 'a nonland card';
          const mayPhrase = effect.may ? 'You may choose' : 'You choose';
          if (effect.handDest === 'exile') {
            if (effect.alsoSameNameExile) {
              return `Target player reveals their hand. ${mayPhrase} ${cardPhrase} from it and exile them. For each card exiled this way, search that player's graveyard, hand, and library for any number of cards with the same name as that card and exile them. Then that player shuffles.`;
            }
            return `Target player reveals their hand. ${mayPhrase} ${cardPhrase} from it and exile it.`;
          }
          if (effect.gainToughnessLife) {
            return `Target opponent reveals their hand. ${mayPhrase} ${cardPhrase} from it. You gain life equal to that creature card's toughness, then that player discards that card.`;
          }
          return `Target player reveals their hand. ${mayPhrase} ${cardPhrase} from it. That player discards that card.`;
        }
        case 'destroyAllNonlandMvLeqX':
          return 'Destroy each nonland permanent with mana value X or less.';
        case 'destroyNoRegenSweep': {
          const scope =
            effect.sweepFilter === 'nonlandPermanents'
              ? 'all nonland permanents'
              : effect.sweepFilter === 'artifactsCreaturesAndLands'
                ? 'all artifacts, creatures, and lands'
                : effect.sweepFilter === 'creaturesPower4OrGreater'
                  ? 'all creatures with power 4 or greater'
                  : effect.sweepFilter === 'nonartifactNonblackCreatures'
                    ? 'all nonartifact, nonblack creatures'
                    : 'all creatures';
          const untap = effect.untapLandsUpTo
            ? ` Untap up to ${numberWord(effect.untapLandsUpTo)} lands you control.`
            : '';
          return `Destroy ${scope}. They can't be regenerated.${untap}`;
        }
        case 'destroyTargetNoRegen': {
          const desc =
            effect.nonblackOnly && effect.nonlandOnly
              ? 'target nonartifact, nonblack creature'
              : effect.nonblackOnly
                ? 'target nonblack creature'
                : 'target creature';
          const kicker = effect.kickerRedDamagePower
            ? ` If this spell was kicked, ${ctx.cardName} deals damage equal to that creature's power to the creature's controller.`
            : '';
          return `Destroy ${desc}. It can't be regenerated.${kicker}`;
        }
        case 'destroyAndControllerToken': {
          const p = effect.power ?? 3;
          const t = effect.toughness ?? 3;
          const colorWord = effect.color ? COLOR_WORDS[effect.color] : 'green';
          const sub = effect.subtype ?? 'Ape';
          const kws = effect.keywords?.length ? ` with ${effect.keywords.join(' and ')}` : '';
          const regen = effect.noRegenerate ? " It can't be regenerated." : '';
          return `Destroy target creature.${regen} Its controller creates ${articleForWord(String(p))} ${String(p)}/${String(t)} ${colorWord} ${sub} creature token${kws}.`;
        }
        case 'destroyNoRegenAndCreateXTokens': {
          const p = effect.power ?? 1;
          const t = effect.toughness ?? 1;
          const colorWord = effect.color ? COLOR_WORDS[effect.color] : 'green';
          const sub = effect.subtype ?? 'Saproling';
          const targetDesc = effect.nonblackOnly ? 'target nonblack creature' : 'target creature';
          return `Destroy ${targetDesc}. It can't be regenerated. Create X ${String(p)}/${String(t)} ${colorWord} ${sub} creature tokens, where X is that creature's mana value.`;
        }
        case 'destroyNoRegenAndDamageTargetPowerOrMv': {
          const desc = effect.nonblackOnly
            ? 'target nonblack creature'
            : effect.subtype
              ? `target ${effect.subtype}`
              : 'target creature';
          const srcProp = effect.damageSource === 'manaValue' ? 'mana value' : 'power';
          return `Destroy ${desc}. It can't be regenerated. ${ctx.cardName} deals damage equal to that permanent's ${srcProp} to its controller.`;
        }
        case 'eachOpponentLoses2XGainTotal':
          return 'Each opponent loses two times X life. You gain life equal to the life lost this way.';
        case 'counterSpellAndControllerCantCast':
          return "Counter target spell. Its controller can't cast spells this turn.";
        case 'returnEachCreatureThatDealtDamage':
          return "Return each creature that dealt damage this turn to its owner's hand.";
        case 'dealDamagePlayerOrPwAndCreature':
          return `${ctx.cardName} deals ${String(n)} damage to target player or planeswalker and ${String(n)} damage to target creature.`;
        case 'fightTargetWithPlusCounter':
          return 'Target creature you control with a +1/+1 counter on it fights target creature an opponent controls.';
        case 'grantControlledCreaturesDiesDamage':
          return `Until end of turn, creatures you control gain "When this creature dies, it deals ${String(n)} damage to target creature an opponent controls."`;
        case 'councilJudgmentVoteExile':
          return "Will of the council — Starting with you, each player votes for a nonland permanent you don't control. Exile each permanent with the most votes or tied for most votes.";
        case 'prismaticEndingConvergeExile':
          return 'Converge — Exile target nonland permanent if its mana value is less than or equal to the number of colors of mana spent to cast this spell.';
        case 'morbidCopySelfSpell':
          return `Morbid — When you cast this spell, if a creature died this turn, you may copy ${ctx.cardName} and may choose a new target for the copy.`;
        case 'darkSalvationZombies':
          return 'Target player creates X 2/2 black Zombie creature tokens, then up to one target creature gets -1/-1 until end of turn for each Zombie that player controls.';
        case 'emptyLaboratoryZombies':
          return 'Sacrifice X Zombies, then reveal cards from the top of your library until you reveal a number of Zombie creature cards equal to the number of Zombies sacrificed this way. Put those cards onto the battlefield and the rest on the bottom of your library in a random order.';
        case 'ghoulsNightOut':
          return "For each player, choose a creature card in that player's graveyard. Put those cards onto the battlefield under your control. They're black Zombies in addition to their other colors and types and they gain decayed.";
        case 'spellPumpKeywordAndCounters': {
          const p = effect.power ?? 2;
          const t = effect.toughness ?? 2;
          const kwPart = effect.keywords?.length ? ` and gains ${effect.keywords.join(' and ')}` : '';
          const ctrWord = effect.counterKind ?? 'flying';
          const cnt = (effect.amount ?? 1) === 1 ? articleForWord(ctrWord) : numberWord(effect.amount ?? 1);
          const scryPart = effect.alsoScry ? ` Scry ${String(effect.alsoScry)}.` : '';
          return `Target creature gets +${String(p)}/+${String(t)}${kwPart} until end of turn. Put ${cnt} ${ctrWord} counter${(effect.amount ?? 1) === 1 ? '' : 's'} on it.${scryPart}`;
        }
        case 'spellTapAndPutCounters': {
          const ctr = effect.counterKind ?? 'stun';
          const cnt = (effect.amount ?? 1) === 1 ? articleForWord(ctr) : numberWord(effect.amount ?? 1);
          const rem =
            effect.printedReminder === true && ctr === 'stun'
              ? ' (If a permanent with a stun counter would become untapped, remove one from it instead.)'
              : '';
          const exilePart = effect.alsoExileTopTwoPlayOneNextTurn
            ? '\nExile the top two cards of your library. Choose one of them. Until the end of your next turn, you may play that card.'
            : '';
          return `Tap target creature. Put ${cnt} ${ctr} counter${(effect.amount ?? 1) === 1 ? '' : 's'} on it.${rem}${exilePart}`;
        }
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: PARETO42_HAND_TARGETS,
      checkParams: noParams,
    },
    listings: { targetCount: true },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  /** 3. Creature, Cycling trigger, Precon, and Cube trigger/activated effects. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto42CreatureAndTriggerAction'),
      mode: z.enum([
        'ifControlGateStealUntapHaste',
        'fightRandomOpponentCreature',
        'damageAnyTargetAtRandom',
        'apexAltisaurFight',
        'discoverEqualSelfToughness',
        'pumpSelfPerControlledLand',
        'archonCrueltyTrigger',
        'yawgmothPutMinusAndDraw',
        'veneratedLoxodonCounters',
        'fblthpEntersDraw',
        'fblthpTargetedShuffle',
        'fallenShinobiExilePlayFree',
        'cyclingDamagePerSubtype',
        'cyclingLifeLossPerSubtype',
        'cyclingSubtypeTeamPumpGrant',
        'cyclingCatsHexproofIndestructible',
        'tamiyoThirdDrawTransform',
        'yidaroCycleShuffleOrPut',
        'prowlingGeistcatcherExile',
        'prowlingGeistcatcherReturn',
        'shadowKinUpkeepMillCopy',
        'enduringInnocenceDraw',
        'diregrafCastZombieToken',
        'diregrafEntersCounters',
        'prowlingGeistcatcherFullSac',
        'cyclingPutCountersAndKeywordCounter',
        'cyclingAgonasaurCountersKeywords',
        'cyclingExileAttackingUpToTwo',
        'cyclingTargetOpponentMinus3',
        'deputyBounceOtherControlled',
        'reiverDemonEtbDestroy',
        'harshMercyTypeSweep',
        'moltenSentryDefineStats',
      ]),
      target: TargetSpecSchema.optional(),
      amount: z.int().min(1).max(20).optional(),
      power: z.int().min(-10).max(20).optional(),
      toughness: z.int().min(-10).max(20).optional(),
      subtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      keywords: z.array(GrantableKeywordSchema).max(3).optional(),
      counterKind: z.string().min(1).max(30).optional(),
      may: z.literal(true).optional(),
      sourceNoun: z.enum(['creature', 'enchantment', 'artifact', 'permanent']).optional(),
    }),
    render: (effect, ctx) => {
      const n = effect.amount ?? 1;
      switch (effect.mode) {
        case 'ifControlGateStealUntapHaste':
          return `If you control two or more ${effect.subtype ?? 'Gate'}s, gain control of target creature an opponent controls until end of turn. Untap that creature. It gains haste until end of turn.`;
        case 'fightRandomOpponentCreature':
          return 'It fights target creature an opponent controls chosen at random.';
        case 'damageAnyTargetAtRandom':
          return `${ctx.cardName} deals ${String(n)} damage to any target chosen at random.`;
        case 'apexAltisaurFight':
          return "It fights up to one target creature you don't control.";
        case 'discoverEqualSelfToughness':
          return 'You may discover X, where X is its toughness.';
        case 'pumpSelfPerControlledLand':
          return `It gets +${String(effect.power ?? 1)}/+${String(effect.toughness ?? 1)} until end of turn for each land you control.`;
        case 'archonCrueltyTrigger':
          return 'Target opponent sacrifices a creature or planeswalker of their choice, discards a card, and loses 3 life. You draw a card and gain 3 life.';
        case 'yawgmothPutMinusAndDraw':
          return 'Put a -1/-1 counter on up to one target creature and draw a card.';
        case 'veneratedLoxodonCounters':
          return 'Put a +1/+1 counter on each creature that convoked it.';
        case 'fblthpEntersDraw':
          return 'Draw a card. If it entered from your library or was cast from your library, draw two cards instead.';
        case 'fblthpTargetedShuffle':
          return `Shuffle ${ctx.cardName} into its owner's library.`;
        case 'fallenShinobiExilePlayFree':
          return 'That player exiles the top two cards of their library. Until end of turn, you may play those cards without paying their mana costs.';
        case 'cyclingDamagePerSubtype':
          return `Have it deal X damage to target creature, where X is the number of ${effect.subtype ?? 'Goblin'}s on the battlefield.`;
        case 'cyclingLifeLossPerSubtype':
          return `Have target player lose life equal to the number of ${effect.subtype ?? 'Zombie'}s on the battlefield.`;
        case 'cyclingSubtypeTeamPumpGrant': {
          const p = effect.power ?? 0;
          const t = effect.toughness ?? 0;
          const sub = `${effect.subtype ?? 'Soldier'} creatures`;
          const kws = effect.keywords?.length ? `gain ${effect.keywords.join(' and ')}` : '';
          if (p !== 0 || t !== 0) {
            return `${sub} get +${String(p)}/+${String(t)}${kws ? ` and ${kws}` : ''} until end of turn.`;
          }
          return `${sub} ${kws} until end of turn.`;
        }
        case 'cyclingCatsHexproofIndestructible':
          return `${effect.subtype ?? 'Cat'}s you control gain hexproof and indestructible until end of turn.`;
        case 'tamiyoThirdDrawTransform': {
          const shortName = ctx.cardName.includes(',')
            ? ctx.cardName.slice(0, ctx.cardName.indexOf(','))
            : ctx.cardName;
          return `Exile ${shortName}, then return her to the battlefield transformed under her owner's control.`;
        }
        case 'yidaroCycleShuffleOrPut':
          return 'Shuffle it into your library from your graveyard. If you have cycled four or more times this game, put it onto the battlefield from your graveyard instead.';
        case 'prowlingGeistcatcherExile':
          return 'Exile it. If that creature was a token, put a +1/+1 counter on this creature.';
        case 'prowlingGeistcatcherReturn':
          return 'Return each card exiled with this creature to the battlefield under your control.';
        case 'shadowKinUpkeepMillCopy':
          return 'Each player mills three cards. You may exile a creature card from among the cards milled this way. If you do, this creature becomes a copy of that card, except it has this ability.';
        case 'enduringInnocenceDraw':
          return 'Draw a card. This ability triggers only once each turn.';
        case 'diregrafCastZombieToken':
          return `Create a tapped 2/2 black ${effect.subtype ?? 'Zombie'} creature token.`;
        case 'cyclingPutCountersAndKeywordCounter': {
          const plusCnt = effect.amount ?? 1;
          const kw = effect.keywords?.[0] ?? effect.counterKind ?? 'trample';
          if (plusCnt > 0 && effect.power === 1) {
            return `Put ${numberWord(plusCnt)} +1/+1 counter${plusCnt === 1 ? '' : 's'} and ${articleForWord(kw)} ${kw} counter on target creature.`;
          }
          return `Put ${articleForWord(kw)} ${kw} counter on target creature you control.`;
        }
        case 'diregrafEntersCounters':
          return `This creature enters with a +1/+1 counter on it for each ${effect.subtype ?? 'Zombie'} card in your graveyard.`;
        case 'prowlingGeistcatcherFullSac':
          return 'Exile that sacrificed creature. If it was a token, put a +1/+1 counter on this creature.';
        case 'cyclingAgonasaurCountersKeywords':
          return 'Put two +1/+1 counters on up to one target creature or Vehicle. It gains trample and indestructible until end of turn.';
        case 'cyclingExileAttackingUpToTwo':
          return 'Exile up to two target attacking creatures.';
        case 'cyclingTargetOpponentMinus3':
          return 'Target creature or Vehicle an opponent controls gets -3/-0 until end of turn.';
        case 'deputyBounceOtherControlled':
          return "Return another target creature you control to its owner's hand.";
        case 'reiverDemonEtbDestroy':
          return "If you cast it from your hand, destroy all nonartifact, nonblack creatures. They can't be regenerated.";
        case 'harshMercyTypeSweep':
          return "Each player chooses a creature type. Destroy all creatures that aren't of a type chosen this way. They can't be regenerated.";
        case 'moltenSentryDefineStats':
          return 'If this creature entered with tails, its base power and toughness are 2/5; otherwise 5/2.';
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: PARETO42_HAND_TARGETS,
      checkParams: noParams,
    },
    listings: { targetCount: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
