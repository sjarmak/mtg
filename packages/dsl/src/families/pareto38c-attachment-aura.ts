/**
 * Pareto 38C — Pure, universal, CR-faithful DSL effect family for remaining
 * `attachment.aura` blockers across Scryfall Paper 30k and the Pinned Catalog:
 *
 * 1. `pareto38cAuraHostCombatAndStat` — CR 508 / 509 / 510 / 602 / 603 / 613 / 701:
 *    Aura ETB tap/untap/freeze with secondary payloads (Bind the Monster, Cocoon,
 *    Kitnap, Marooned, Airtight Alibi, Grim Reaper's Sprint), host/group until-EOT
 *    combat pumps & keyword grants (Due Diligence, Veteran's Voice, Earthlore,
 *    Tourach's Gate, Crown of Fury, Mob Mentality, Friendly Neighborhood, Maze's
 *    Mantle, Sentinel's Mark, Pemmin's Aura, Rowan's/Elspeth's Talent), power-gated
 *    unblockable (Writ of Passage), host/Aura damage triggers & activations (Pain
 *    for All, Fire Whip, Krovikan Plague, Archery Training, Festering Wound,
 *    Artifact Possession, Consuming Ferocity, Unnatural Hunger, Orcish Mine, Relic
 *    Bind), counter-lifecycle Auras (Tourach's Gate, Cocoon, Heliod's Punishment,
 *    Merseine, Traveling Plague, Withering Hex, Chromatic Armor, Vivien's/Teferi's
 *    Talent, Acquired Mutation, Snake Cult Initiation), Genju / Emergence land
 *    animation, removal/exile/shuffle/control-shift (Sigarda's Imprisonment,
 *    Uneasy Alliance, Path to Redemption, Spiral into Solitude, Watery Grasp,
 *    Detention Vortex, Custody Battle, Imprison, Liliana's Talent, Cracked Skull,
 *    Sporogenic Infection, Parallax Dementia, Cunning, Tenuous Truce), and
 *    stack/prevention/color actions (Equinox, Samite Blessing, Captured by the
 *    Consulate, Sisay's Ingenuity, Dream Coat, Plumes of Peace).
 *
 * 2. `pareto38cAuraZoneAndRecursion` — CR 400-406 / 603 / 614 / 701 / 707:
 *    Graveyard reanimation & reattachment (Animate Dead, Kaya's Ghostform, Changing
 *    Loyalty, Next of Kin, Traveling Plague, Meandered Towershell), graveyard
 *    return / cast-from-graveyard / Aura swap (Spectral Steel, Alien Symbiosis,
 *    Demonic Embrace, Raffine's Guidance, Arcanum Wings), draw/mill/discard/look/
 *    flashback (Vampirism, Krovikan Plague, Stark's Ingenuity, Coercive Impetus,
 *    Nerd Rage, Tenuous Truce, Fear of Death, Song of Stupefaction, Disturbing
 *    Conversion, Cracked Skull, Vivien's Talent, Lost in Memories, Spellweaver
 *    Volute, Liliana's Talent, Wheel of Sun and Moon), and spell/loyalty/token
 *    copying (Rowan's Talent, Moonlit Meditation, Don't Worry About It, Krovikan
 *    Whispers, Decomposition, Motion Sickness).
 *
 * 3. `pareto38cAuraTokenAndMechanic` — CR 111 / 701 / 702 / 707 / 724:
 *    Aura token & Role creation (Friendly Neighborhood, Elspeth's Talent, Born to
 *    Drive, Careful Cultivation, Gift of Wrath, Animal Friend, Giant Inheritance,
 *    Overencumbered), venture into the dungeon (Find the Path, Precipitous Drop,
 *    Fly), combat/land mana bonuses (Mark of Sakiko, Bigger on the Inside, Leyline
 *    Immersion), Overencumbered combat tax, Teferi's Talent instant-loyalty emblem,
 *    and cast/ripple/commander-enchantment triggers.
 *
 * 4. `pareto38cAuraStaticAndRule` — CR 303.4 / 604 / 613 / 614 / 702:
 *    Continuous/static/replacement Aura rules applied while attached: dynamic P/T
 *    scaling (Fear of Death, Disturbing Conversion, Song of Stupefaction,
 *    Vampirism, Aspect of Wolf, Snowblind, Precipitous Drop, Traveling Plague,
 *    Withering Hex), combat/blocking restrictions (Street Savvy, Aether Web,
 *    Ironclaw Curse, Awesome Presence, Cloak of Invisibility, Artifact Ward,
 *    Kirtar's Desire, Airtight Alibi, Lost in Thought, Brand of Ill Omen,
 *    Predatory Impetus, Cooperation, Teferi's Curse, Coalition Flag, The Sound of
 *    Drums, Kumano's Blessing, Bewitching Leechcraft, Nerd Rage), protection &
 *    Emergence sacrifice shields (Prismatic Ward, Chromatic Armor, Pledge of
 *    Loyalty, Harmonious/Crackling Emergence), polymorph/copy rules (Metamorphic
 *    Alteration, In Too Deep, Imprisoned in the Moon, Swift Reconfiguration,
 *    Lithoform Blight, Puppet Crafting, Retro-Mutation, Unable to Scream), and
 *    Aura cost discounts / alt-cast metadata (Strong Back, Grim Reaper's Sprint,
 *    Swampsnare Trap, Timely Ward, Containment Membrane, Demonic Ruckus, Kitnap).
 */
import { z } from 'zod';
import { CounterKindSchema } from '../counters';
import { formatManaCost, ManaCostSchema } from '../mana';
import { TargetSpecSchema } from '../targets';
import { numberWord } from '../text-util';
import {
  COLOR_WORDS,
  ColorSchema,
  GRANTABLE_KEYWORD_PRINT_NAMES,
  GrantableKeywordSchema,
  KEYWORD_PRINT_NAMES,
  KeywordSchema,
  SUBTYPE_PATTERN,
} from '../vocabulary';
import { defineEffectKind } from './family';

const noParams = () => [];

const AURA_HAND_AUTHORED_TARGETS = [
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
  'targetNonlandPermanentOpponentControls',
  'targetArtifactOrEnchantment',
  'targetCardInYourGraveyard',
  'targetCardInAGraveyard',
] as const;

function renderColors38c(colors: readonly z.infer<typeof ColorSchema>[]): string {
  if (colors.length === 0) return 'colorless';
  const words = colors.map((c) => COLOR_WORDS[c]);
  if (words.length === 1) return words[0]!;
  if (words.length === 2) return `${words[0]!} and ${words[1]!}`;
  return `${words.slice(0, -1).join(', ')}, and ${words[words.length - 1]!}`;
}

function renderGrantableKeywords38c(
  keywords: readonly (keyof typeof GRANTABLE_KEYWORD_PRINT_NAMES)[],
): string {
  const names = keywords.map((k) => GRANTABLE_KEYWORD_PRINT_NAMES[k]);
  if (names.length <= 1) return names[0] ?? '';
  if (names.length === 2) return `${names[0]!} and ${names[1]!}`;
  return `${names.slice(0, -1).join(', ')}, and ${names[names.length - 1]!}`;
}

function formatSigned38c(n: number): string {
  return n < 0 ? String(n) : `+${String(n)}`;
}

export const pareto38cAttachmentAuraFamily = [
  // =========================================================================
  // 1. Combat, Stats, Tap/Untap, Damage, Counters, Land Animation & Removal
  // =========================================================================
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto38cAuraHostCombatAndStat'),
      mode: z.enum([
        'tapHostAndSecondary',
        'untapHostAndBuff',
        'untapHostOrTarget',
        'pumpHostOrGroupUntilEot',
        'hostCantBeBlockedThisTurn',
        'hostDealsDamage',
        'counterLifecycleAction',
        'animateEnchantedLand',
        'destroyOrExileHostOrCreature',
        'stackOrPreventionAction',
      ]),
      buffScope: z
        .enum([
          'host',
          'targetCreature',
          'targetOtherCreature',
          'targetBlockingCreature',
          'attackingCreaturesYouControl',
          'creaturesYouControl',
          'hostAndSharedCreatureType',
          'allControlledCreatures',
        ])
        .optional(),
      power: z.int().min(-20).max(20).optional(),
      toughness: z.int().min(-20).max(20).optional(),
      amount: z.int().min(0).max(20).optional(),
      maxPower: z.int().min(0).max(20).optional(),
      scaleBy: z.enum(['none', 'attackingCreatures', 'controlledCreatures', 'ifTenCardsInHand']).optional(),
      keywords: z.array(GrantableKeywordSchema).max(4).optional(),
      landKeywords: z.array(KeywordSchema).max(3).optional(),
      colors: z.array(ColorSchema).max(5).optional(),
      subtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).max(3).optional(),
      counter: CounterKindSchema.optional(),
      optionalManaCost: ManaCostSchema.optional(),
      dealHostPowerDamageToController: z.literal(true).optional(),
      putStunCountersIfNoGift: z.literal(true).optional(),
      markUnprepared: z.literal(true).optional(),
      clearSuspected: z.literal(true).optional(),
      extraCombatIfMainPhase: z.literal(true).optional(),
      onlyIfHostHasToxic: z.literal(true).optional(),
      onlyIfCastMainPhase: z.literal(true).optional(),
      switchPlusMinusOne: z.literal(true).optional(),
      damageSource: z.enum(['fixed', 'hostPower', 'triggeringDamage', 'auraCounters']).optional(),
      recipient: z
        .enum(['target', 'eachOpponent', 'hostController', 'hostControllerUnlessSacAnother'])
        .optional(),
      putMinusZeroMinusOneOnHost: z.literal(true).optional(),
      counterOp: z
        .enum([
          'putOnSelf',
          'removeFromSelfOrSacrifice',
          'removeFromSelfOrUpgradeHost',
          'removeFromSelfAndDestroyAtZero',
          'removeFromSelfDestroyHostAndDamage',
          'putPlusOneZeroAndCheckThree',
          'putLoyaltyOnHost',
          'putPlusOneOnTargetOrHost',
          'putRadOnDefendingPlayer',
          'putPoisonOnDefendingPlayer',
          'putSleightAndChooseColor',
        ])
        .optional(),
      landGrantedAbility: z.enum(['none', 'damageGainLife', 'pumpBlackPlusOne']).optional(),
      removalOp: z
        .enum([
          'destroyHost',
          'destroyHostCantRegenerate',
          'exileHost',
          'shuffleHostIntoLibrary',
          'destroyTriggeringCreature',
          'destroyOtherEnchantedCreature',
          'targetPlayerSacrificesOtherCreature',
          'sacrificeSelf',
          'destroySelf',
          'delayedSacrificeSelfAtCleanup',
          'hostControllerGivesControlUnlessSacLand',
          'imprisonTapOrCounterUnlessPay',
          'sacrificeHostUnlessAttacked',
        ])
        .optional(),
      createTokenKind: z.enum(['Blood', 'Ninja11', 'Ally11']).optional(),
      stackOp: z
        .enum([
          'counterSpellDestroyingControlledLand',
          'preventNextSourceDamageToTarget',
          'redirectSingleTargetOpponentSpellToHost',
          'changeTargetColorUntilEot',
          'changeHostColor',
          'relicBindModalDamageOrLife',
          'tapTargetCreature',
        ])
        .optional(),
      optional: z.literal(true).optional(),
      target: TargetSpecSchema.optional(),
    }),
    render: (effect) => {
      switch (effect.mode) {
        case 'tapHostAndSecondary': {
          if (effect.optionalManaCost !== undefined) {
            return `You may pay ${formatManaCost(effect.optionalManaCost)}. If you do, tap enchanted permanent.`;
          }
          if (effect.dealHostPowerDamageToController === true) {
            return 'Tap enchanted creature. It deals damage to you equal to its power.';
          }
          if (effect.putStunCountersIfNoGift === true) {
            return "Tap enchanted creature. If the gift wasn't promised, put three stun counters on it.";
          }
          if (effect.counter !== undefined && effect.amount !== undefined) {
            return `Tap enchanted creature and put ${numberWord(effect.amount)} ${effect.counter} counters on this Aura.`;
          }
          if (effect.markUnprepared === true) {
            return 'Tap enchanted creature. It becomes unprepared.';
          }
          return 'Tap enchanted permanent.';
        }
        case 'untapHostAndBuff': {
          if (effect.buffScope === 'allControlledCreatures') {
            return effect.extraCombatIfMainPhase === true
              ? "Untap each creature you control. If it's your main phase, there is an additional combat phase after this phase."
              : 'Untap each creature you control.';
          }
          const kws = effect.keywords?.length
            ? ` It gains ${renderGrantableKeywords38c(effect.keywords)} until end of turn.`
            : '';
          const unsusp =
            effect.clearSuspected === true ? " If it's suspected, it's no longer suspected." : '';
          return `Untap enchanted creature.${kws}${unsusp}`;
        }
        case 'untapHostOrTarget':
          return effect.target !== undefined ? 'Untap target permanent.' : 'Untap enchanted permanent.';
        case 'pumpHostOrGroupUntilEot': {
          if (effect.switchPlusMinusOne === true) {
            return 'Enchanted creature gets +1/-1 or -1/+1 until end of turn.';
          }
          const subject =
            effect.buffScope === 'attackingCreaturesYouControl'
              ? 'Attacking creatures you control'
              : effect.buffScope === 'creaturesYouControl'
                ? 'Creatures you control'
                : effect.buffScope === 'targetOtherCreature'
                  ? 'Target creature you control other than enchanted creature'
                  : effect.buffScope === 'targetBlockingCreature'
                    ? 'Target blocking creature'
                    : effect.buffScope === 'targetCreature'
                      ? 'Target creature'
                      : effect.buffScope === 'hostAndSharedCreatureType'
                        ? 'Enchanted creature and other creatures that share a creature type with it'
                        : 'Enchanted creature';
          const plural =
            effect.buffScope === 'attackingCreaturesYouControl' ||
            effect.buffScope === 'creaturesYouControl' ||
            effect.buffScope === 'hostAndSharedCreatureType';
          const parts: string[] = [];
          if (effect.scaleBy === 'attackingCreatures') {
            parts.push(
              `${plural ? 'get' : 'gets'} +X/+0 until end of turn, where X is the number of attacking creatures`,
            );
          } else if (effect.scaleBy === 'controlledCreatures') {
            parts.push(`${plural ? 'get' : 'gets'} +1/+1 until end of turn for each creature you control`);
          } else if (effect.power !== undefined || effect.toughness !== undefined) {
            parts.push(
              `${plural ? 'get' : 'gets'} ${formatSigned38c(effect.power ?? 0)}/${formatSigned38c(effect.toughness ?? 0)}`,
            );
          }
          if (effect.keywords && effect.keywords.length > 0) {
            parts.push(`${plural ? 'gain' : 'gains'} ${renderGrantableKeywords38c(effect.keywords)}`);
          }
          const core = parts.join(' and ');
          const withDuration = core.includes('until end of turn') ? core : `${core} until end of turn`;
          const prefix =
            effect.onlyIfHostHasToxic === true
              ? 'If enchanted creature has toxic, '
              : effect.onlyIfCastMainPhase === true
                ? 'If you cast this Aura during your main phase, '
                : effect.scaleBy === 'ifTenCardsInHand'
                  ? 'If you have ten or more cards in hand, '
                  : '';
          return `${prefix}${prefix ? subject.toLowerCase() : subject} ${withDuration}.`;
        }
        case 'hostCantBeBlockedThisTurn': {
          const maxClause = effect.maxPower !== undefined ? ` with power ${effect.maxPower} or less` : '';
          return effect.target !== undefined
            ? `Target creature${maxClause} can't be blocked this turn.`
            : `Enchanted creature${maxClause} can't be blocked this turn.`;
        }
        case 'hostDealsDamage': {
          const amtText =
            effect.damageSource === 'hostPower'
              ? 'damage equal to its power'
              : effect.damageSource === 'triggeringDamage'
                ? 'that much damage'
                : effect.damageSource === 'auraCounters'
                  ? 'X damage, where X is the number of counters on this Aura'
                  : `${effect.amount ?? 1} damage`;
          const destText =
            effect.recipient === 'eachOpponent'
              ? 'each opponent'
              : effect.recipient === 'hostController'
                ? "enchanted permanent's controller"
                : effect.recipient === 'hostControllerUnlessSacAnother'
                  ? "enchanted creature's controller unless they sacrifice another creature of their choice"
                  : 'target';
          const extra =
            effect.putMinusZeroMinusOneOnHost === true ? ' Put a -0/-1 counter on enchanted creature.' : '';
          return `This Aura deals ${amtText} to ${destText}.${extra}`;
        }
        case 'counterLifecycleAction': {
          const cnt = effect.amount ?? 1;
          switch (effect.counterOp) {
            case 'removeFromSelfOrSacrifice':
              return 'Remove a counter from this Aura. If there are no counters on this Aura, sacrifice it.';
            case 'removeFromSelfOrUpgradeHost':
              return "Remove a counter from this Aura. If you can't, sacrifice it, put a +1/+1 counter on enchanted creature, and it gains flying.";
            case 'removeFromSelfAndDestroyAtZero':
              return 'Remove a counter from this Aura. Then if it has no counters on it, destroy this Aura.';
            case 'removeFromSelfDestroyHostAndDamage':
              return "Remove a counter from this Aura. When the last counter is removed, destroy enchanted land and deal 2 damage to that land's controller.";
            case 'putPlusOneZeroAndCheckThree':
              return "Put a +1/+0 counter on enchanted creature. If it has three or more, it deals damage equal to its power to its controller, then destroy it and it can't be regenerated.";
            case 'putLoyaltyOnHost':
              return `Put ${numberWord(cnt)} loyalty counter${cnt === 1 ? '' : 's'} on enchanted planeswalker.`;
            case 'putPlusOneOnTargetOrHost':
              return `Put ${numberWord(cnt)} +1/+1 counter${cnt === 1 ? '' : 's'} on ${effect.target !== undefined ? 'target creature' : 'enchanted creature'}.`;
            case 'putRadOnDefendingPlayer':
              return `Defending player gets ${numberWord(cnt)} rad counter${cnt === 1 ? '' : 's'}.`;
            case 'putPoisonOnDefendingPlayer':
              return `Defending player gets ${numberWord(cnt)} poison counter${cnt === 1 ? '' : 's'}.`;
            case 'putSleightAndChooseColor':
              return 'Put a sleight counter on this Aura and choose a color.';
            default:
              return `${effect.optional === true ? 'You may put' : 'Put'} ${numberWord(cnt)} counter${cnt === 1 ? '' : 's'} on this Aura.`;
          }
        }
        case 'animateEnchantedLand': {
          const p = effect.power ?? 2;
          const t = effect.toughness ?? 2;
          const col = renderColors38c(effect.colors ?? []);
          const sub = (effect.subtypes ?? ['Spirit']).join(' ');
          return `Until end of turn, enchanted land becomes a ${p}/${t} ${col} ${sub} creature. It's still a land.`;
        }
        case 'destroyOrExileHostOrCreature': {
          const tokenSuffix =
            effect.createTokenKind === 'Blood'
              ? ' Create a Blood token.'
              : effect.createTokenKind === 'Ninja11'
                ? ' Create a 1/1 black Ninja creature token.'
                : effect.createTokenKind === 'Ally11'
                  ? ' Create a 1/1 white Ally creature token.'
                  : '';
          switch (effect.removalOp) {
            case 'destroyHostCantRegenerate':
              return "Destroy enchanted creature. It can't be regenerated.";
            case 'exileHost':
              return `Exile enchanted creature.${tokenSuffix}`;
            case 'shuffleHostIntoLibrary':
              return "Enchanted creature's owner shuffles it into their library.";
            case 'destroyTriggeringCreature':
              return 'Destroy that creature.';
            case 'destroyOtherEnchantedCreature':
              return 'Destroy the other enchanted creature.';
            case 'targetPlayerSacrificesOtherCreature':
              return 'Target player sacrifices a creature of their choice other than enchanted creature.';
            case 'sacrificeSelf':
              return 'Sacrifice this Aura.';
            case 'destroySelf':
              return 'Destroy this Aura.';
            case 'delayedSacrificeSelfAtCleanup':
              return 'Sacrifice this Aura at the beginning of the next cleanup step.';
            case 'hostControllerGivesControlUnlessSacLand':
              return 'Target opponent gains control of enchanted creature unless its controller sacrifices a land.';
            case 'imprisonTapOrCounterUnlessPay':
              return 'You may pay {1}. If you do, tap enchanted creature and remove it from combat; otherwise destroy this Aura.';
            case 'sacrificeHostUnlessAttacked':
              return 'Sacrifice enchanted creature unless it attacked this turn.';
            default:
              return 'Destroy enchanted creature.';
          }
        }
        case 'stackOrPreventionAction': {
          switch (effect.stackOp) {
            case 'counterSpellDestroyingControlledLand':
              return 'Counter target spell if it would destroy a land you control.';
            case 'preventNextSourceDamageToTarget':
              return 'The next time a source of your choice would deal damage to target creature this turn, prevent that damage.';
            case 'redirectSingleTargetOpponentSpellToHost':
              return 'Change the target of that spell to enchanted creature if able.';
            case 'changeTargetColorUntilEot':
              return 'Target creature becomes the color of your choice until end of turn.';
            case 'changeHostColor':
              return 'Enchanted creature becomes the color or colors of your choice.';
            case 'relicBindModalDamageOrLife':
              return 'Choose one — This Aura deals 1 damage to target player or planeswalker; or target player gains 1 life.';
            default:
              return 'Tap target creature.';
          }
        }
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: AURA_HAND_AUTHORED_TARGETS,
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  // =========================================================================
  // 2. Zone Transitions, Reanimation, Recursion, Draw/Mill/Discard & Copy
  // =========================================================================
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto38cAuraZoneAndRecursion'),
      mode: z.enum([
        'reanimateAndAttach',
        'returnHostToBattlefieldUnderYourControl',
        'nextOfKinPutLesserMvCreatureAndReattach',
        'returnSelfFromGraveyardToBattlefield',
        'exileHostAndAuraReturnAttackingNextTurn',
        'exileSelfGyReturnOtherAuraOrEquipment',
        'castSelfFromGraveyard',
        'auraSwap',
        'drawCards',
        'millCards',
        'lookHandDiscardNonland',
        'lookTopPutCreatureOrLandToHand',
        'exileTopPlayThisTurn',
        'grantFlashbackInstantOrSorceryInGy',
        'copyEnchantedInstantInGyAndCastFree',
        'reanimateAllGraveyardCreatures',
        'wheelOfSunAndMoonBottomLibrary',
        'copyActivatedLoyaltyAbility',
        'copyEnchantedSpellOnCast',
        'replaceFirstTokensWithHostCopies',
        'visitAttractionAttachToTappedCreature',
        'krovikanWhispersAgeLifeLoss',
        'hostControllerLosesLife',
        'putStickerAndFight',
      ]),
      amount: z.int().min(0).max(20).optional(),
      loseLife: z.int().min(0).max(20).optional(),
      delayedAtNextUpkeep: z.literal(true).optional(),
      payXToDrawX: z.literal(true).optional(),
      eachPlayer: z.literal(true).optional(),
      youAndEnchantedOpponent: z.literal(true).optional(),
      optional: z.literal(true).optional(),
      discardExtraCost: z.literal(true).optional(),
      payLifeExtraCost: z.int().min(1).max(10).optional(),
      altCastManaCost: ManaCostSchema.optional(),
      target: TargetSpecSchema.optional(),
    }),
    render: (effect) => {
      switch (effect.mode) {
        case 'reanimateAndAttach':
          return 'Return enchanted creature card from a graveyard to the battlefield under your control and attach this Aura to it.';
        case 'returnHostToBattlefieldUnderYourControl':
          return 'Return enchanted permanent to the battlefield under your control.';
        case 'nextOfKinPutLesserMvCreatureAndReattach':
          return 'You may put a creature card you own with lesser mana value from your hand onto the battlefield and return this Aura attached to it.';
        case 'returnSelfFromGraveyardToBattlefield':
          return "Return this Aura from its owner's graveyard to the battlefield.";
        case 'exileHostAndAuraReturnAttackingNextTurn':
          return 'Exile enchanted creature and this Aura. Return them to the battlefield tapped and attacking on your next turn.';
        case 'exileSelfGyReturnOtherAuraOrEquipment':
          return 'Return another target Aura or Equipment card from your graveyard to your hand.';
        case 'castSelfFromGraveyard':
          return 'You may cast this card from your graveyard.';
        case 'auraSwap':
          return 'Exchange this Aura with an Aura card in your hand.';
        case 'drawCards': {
          if (effect.payXToDrawX === true) return 'You may pay {X}. If you do, draw X cards.';
          if (effect.delayedAtNextUpkeep === true) {
            return "Draw a card at the beginning of the next turn's upkeep.";
          }
          if (effect.youAndEnchantedOpponent === true) {
            return 'You and enchanted opponent each draw a card.';
          }
          const n = effect.amount ?? 1;
          const lifeClause =
            effect.loseLife !== undefined && effect.loseLife > 0 ? ` and lose ${effect.loseLife} life` : '';
          return `Draw ${n === 1 ? 'a card' : `${numberWord(n)} cards`}${lifeClause}.`;
        }
        case 'millCards': {
          const n = effect.amount ?? 2;
          const actor =
            effect.eachPlayer === true
              ? 'Each player mills'
              : effect.optional === true
                ? 'You may mill'
                : 'Mill';
          return `${actor} ${numberWord(n)} card${n === 1 ? '' : 's'}.`;
        }
        case 'lookHandDiscardNonland':
          return "Look at target player's hand. You may choose a nonland card from it. That player discards that card.";
        case 'lookTopPutCreatureOrLandToHand':
          return 'Look at the top four cards of your library. You may reveal a creature or land card from among them and put it into your hand. Put the rest on the bottom of your library in a random order.';
        case 'exileTopPlayThisTurn':
          return 'Exile the top card of your library. You may play it this turn.';
        case 'grantFlashbackInstantOrSorceryInGy':
          return 'Target instant or sorcery card in your graveyard gains flashback until end of turn.';
        case 'copyEnchantedInstantInGyAndCastFree':
          return 'Copy the enchanted instant card. You may cast the copy without paying its mana cost.';
        case 'reanimateAllGraveyardCreatures':
          return 'Put all creature cards from all graveyards onto the battlefield under your control.';
        case 'wheelOfSunAndMoonBottomLibrary':
          return "If a card would be put into enchanted player's graveyard from anywhere, instead reveal it and put it on the bottom of that player's library.";
        case 'copyActivatedLoyaltyAbility':
          return 'Copy that loyalty ability. You may choose new targets for the copy.';
        case 'copyEnchantedSpellOnCast':
          return 'Copy enchanted spell.';
        case 'replaceFirstTokensWithHostCopies':
          return 'The first time you would create one or more tokens each turn, you may instead create that many tokens that are copies of enchanted permanent.';
        case 'visitAttractionAttachToTappedCreature':
          return 'You may attach this Aura to target tapped creature.';
        case 'krovikanWhispersAgeLifeLoss':
          return 'You lose 2 life for each age counter on this Aura.';
        case 'hostControllerLosesLife':
          return `Enchanted creature's controller loses ${effect.amount ?? 2} life.`;
        case 'putStickerAndFight':
          return "Put a name sticker on this Aura. Enchanted creature fights up to one target creature you don't control.";
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: AURA_HAND_AUTHORED_TARGETS,
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // =========================================================================
  // 3. Tokens, Roles, Venture, Mana Bonuses & Aura-Specific Mechanics
  // =========================================================================
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto38cAuraTokenAndMechanic'),
      mode: z.enum([
        'createTokens',
        'createMonsterRoleOnTargetAttacker',
        'createClueFoodJunkForEnchantedOpponent',
        'ventureIntoDungeon',
        'addCombatDamageGreenManaRetained',
        'addTwoAnyColorManaNextSpellCascade',
        'addFiveManaForSpells',
        'overencumberedCombatTax',
        'emblemInstantLoyalty',
        'planeswalkerificateLoyaltyRule',
        'castTriggerDrawCard',
        'rippleCopyCast',
        'animateSpellOnStack',
      ]),
      count: z.int().min(1).max(10).optional(),
      power: z.int().min(0).max(20).optional(),
      toughness: z.int().min(0).max(20).optional(),
      colors: z.array(ColorSchema).max(5).optional(),
      subtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).max(3).optional(),
      keywords: z.array(KeywordSchema).max(3).optional(),
      tokenAbility: z.enum(['none', 'pilotCrew2', 'tapAddGreen']).optional(),
      plusOneCountersPerOtherAttachment: z.literal(true).optional(),
      target: TargetSpecSchema.optional(),
    }),
    render: (effect) => {
      switch (effect.mode) {
        case 'createTokens': {
          const n = effect.count ?? 1;
          const p = effect.power ?? 1;
          const t = effect.toughness ?? 1;
          const col = renderColors38c(effect.colors ?? []);
          const sub = (effect.subtypes ?? ['Creature']).join(' ');
          const kwText =
            effect.keywords && effect.keywords.length > 0
              ? ` with ${effect.keywords.map((k) => KEYWORD_PRINT_NAMES[k]).join(' and ')}`
              : '';
          return `Create ${n === 1 ? 'a' : numberWord(n)} ${p}/${t} ${col} ${sub} creature token${n === 1 ? '' : 's'}${kwText}.`;
        }
        case 'createMonsterRoleOnTargetAttacker':
          return 'Create a Monster Role token attached to up to one target attacking creature.';
        case 'createClueFoodJunkForEnchantedOpponent':
          return 'Enchanted opponent creates a Clue token, a Food token, and a Junk token.';
        case 'ventureIntoDungeon':
          return 'Venture into the dungeon.';
        case 'addCombatDamageGreenManaRetained':
          return "Add that much {G}. Until end of turn, you don't lose this mana as steps and phases end.";
        case 'addTwoAnyColorManaNextSpellCascade':
          return 'Target player adds two mana of any one color. The next spell they cast this turn has cascade.';
        case 'addFiveManaForSpells':
          return 'Add five mana in any combination of colors. Spend this mana only to cast spells.';
        case 'overencumberedCombatTax':
          return "Enchanted opponent may pay {1} for each artifact they control. If they don't, creatures can't attack this combat.";
        case 'emblemInstantLoyalty':
          return "You get an emblem with 'You may activate loyalty abilities of planeswalkers you control on any player's turn any time you could cast an instant.'";
        case 'planeswalkerificateLoyaltyRule':
          return "Enchanted creature is a planeswalker in addition to its other types, can't block, and gains loyalty abilities.";
        case 'castTriggerDrawCard':
          return 'When you cast this spell, draw a card.';
        case 'rippleCopyCast':
          return 'Reveal the top four cards of your library and cast spells with the same name without paying their mana costs.';
        case 'animateSpellOnStack':
          return 'Put enchanted instant or sorcery onto the battlefield as a creature with power and toughness equal to its mana value.';
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: AURA_HAND_AUTHORED_TARGETS,
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // =========================================================================
  // 4. Specialized Aura Static / Continuous / Replacement Rules
  // =========================================================================
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto38cAuraStaticAndRule'),
      mode: z.enum([
        'dynamicPtScale',
        'combatOrBlockRestriction',
        'protectionOrPrevention',
        'polymorphOrCopyHost',
        'costDiscountOrAltCast',
        'enchantedLandOrHostLock',
      ]),
      scaleKind: z
        .enum([
          'yourGraveyardMinusPower',
          'hostControllerGraveyardMinusPower',
          'yourPermanentGraveyardMinusPower',
          'otherControlledCreaturesPlusOne',
          'otherCreaturesYouControlMinusOne',
          'forestsHalfRounded',
          'snowLandsMinusXY',
          'completedDungeonMinusFive',
          'plagueCountersMinusOne',
          'nameStickersEightLetters',
        ])
        .optional(),
      restrictionKind: z
        .enum([
          'blockLandwalkAsNormal',
          'blockShadowAsNormal',
          'cantBlockPowerGteToughness',
          'cantBeBlockedUnlessPayPerBlocker',
          'cantBeBlockedExceptWalls',
          'cantBeBlockedByArtifactCreatures',
          'thresholdCantBlock',
          'cantBeSuspected',
          'cantAttackOrBlockUnlessExileThreeGy',
          'hostControllerCantCastCreatures',
          'mustBeBlockedIfAble',
          'banding',
          'phasing',
          'tantrum',
          'flagbearerRedirect',
          'doubleHostCombatDamage',
          'exileCreaturesDamagedByHost',
          'hostUntapRequiresRemovePlusOne',
          'noMaxHandSize',
        ])
        .optional(),
      protKind: z
        .enum([
          'preventDamageFromChosenColor',
          'preventAndUntargetableByArtifacts',
          'protectionFromEachColorYouControl',
          'protectionFromOxen',
          'emergenceIndestructibleSacShield',
        ])
        .optional(),
      polyKind: z
        .enum([
          'copyChosenCreature',
          'colorlessClueArtifact',
          'colorlessLandTapC',
          'vehicleCrew5',
          'solRing',
          'loseLandTypesTapCOrPayLifeAny',
          'construct55',
          'turtle01CantAttack',
          'faceDownCantTurnFaceUp',
          'unstickerifyLock',
        ])
        .optional(),
      discountKind: z
        .enum([
          'equipAndAuraTargetingHostCost3Less',
          'morbidCost3Less',
          'cost1LessIfTargetingFlying',
          'flashIfTargetingCommander',
          'flashIfTeamwork',
          'surgeAltCost',
          'plotAltCost',
          'enchantedCardInHandCost1Less',
          'giftCardPromise',
        ])
        .optional(),
      lockKind: z.enum(['doesNotUntapWhileAuraHasCounter', 'cantBeBeamedUp']).optional(),
      amount: z.int().min(0).max(20).optional(),
    }),
    render: (effect) => {
      switch (effect.mode) {
        case 'dynamicPtScale': {
          switch (effect.scaleKind) {
            case 'yourGraveyardMinusPower':
              return 'Enchanted creature gets -X/-0, where X is the number of cards in your graveyard.';
            case 'hostControllerGraveyardMinusPower':
              return "Enchanted creature gets -X/-0, where X is the number of cards in its controller's graveyard.";
            case 'yourPermanentGraveyardMinusPower':
              return 'Enchanted creature gets -X/-0, where X is the number of permanent cards in your graveyard.';
            case 'otherControlledCreaturesPlusOne':
              return 'Enchanted creature gets +1/+1 for each other creature you control.';
            case 'otherCreaturesYouControlMinusOne':
              return 'Other creatures you control get -1/-1.';
            case 'forestsHalfRounded':
              return 'Enchanted creature gets +X/+X, where X is half the number of Forests you control, rounded down.';
            case 'snowLandsMinusXY':
              return 'Enchanted creature gets -X/-X, where X is the number of snow lands you control.';
            case 'completedDungeonMinusFive':
              return 'Enchanted creature gets -5/-0 as long as you have completed a dungeon.';
            case 'plagueCountersMinusOne':
              return 'Enchanted creature gets -1/-1 for each plague counter on this Aura.';
            case 'nameStickersEightLetters':
              return 'Enchanted creature gets +3/+3 as long as it has a name sticker with eight or more letters.';
            default:
              return 'Enchanted creature gets +1/+1 for each matching permanent you control.';
          }
        }
        case 'combatOrBlockRestriction': {
          switch (effect.restrictionKind) {
            case 'blockLandwalkAsNormal':
              return "Enchanted creature can block creatures with landwalk abilities as though they didn't have those abilities.";
            case 'blockShadowAsNormal':
              return 'Enchanted creature can block creatures with shadow as though they had shadow.';
            case 'cantBlockPowerGteToughness':
              return "Enchanted creature can't block creatures with power greater than or equal to its toughness.";
            case 'cantBeBlockedUnlessPayPerBlocker':
              return `Enchanted creature can't be blocked unless defending player pays {${String(effect.amount ?? 1)}} for each creature blocking it.`;
            case 'cantBeBlockedExceptWalls':
              return "Enchanted creature can't be blocked except by Walls.";
            case 'cantBeBlockedByArtifactCreatures':
              return "Enchanted creature can't be blocked by artifact creatures.";
            case 'thresholdCantBlock':
              return "As long as seven or more cards are in your graveyard, enchanted creature can't block.";
            case 'cantBeSuspected':
              return "Enchanted creature can't be suspected.";
            case 'cantAttackOrBlockUnlessExileThreeGy':
              return "Enchanted creature can't attack or block unless its controller exiles three cards from their graveyard.";
            case 'hostControllerCantCastCreatures':
              return "Enchanted permanent's controller can't cast creature spells.";
            case 'mustBeBlockedIfAble':
              return 'Enchanted creature must be blocked if able.';
            case 'banding':
              return 'Enchanted creature has banding.';
            case 'phasing':
              return 'Enchanted creature has phasing.';
            case 'tantrum':
              return 'Enchanted creature attacks each combat if able.';
            case 'flagbearerRedirect':
              return 'While choosing targets as part of casting a spell or activating an ability, your opponents must choose at least one Flagbearer on the battlefield if able.';
            case 'doubleHostCombatDamage':
              return 'If enchanted creature would deal combat damage, it deals double that damage instead.';
            case 'exileCreaturesDamagedByHost':
              return 'If a creature dealt damage by enchanted creature this turn would die, exile it instead.';
            case 'hostUntapRequiresRemovePlusOne':
              return "Enchanted creature doesn't untap during its controller's untap step unless they remove a +1/+1 counter from it.";
            case 'noMaxHandSize':
              return 'You have no maximum hand size.';
            default:
              return "Enchanted creature can't attack or block.";
          }
        }
        case 'protectionOrPrevention': {
          switch (effect.protKind) {
            case 'preventDamageFromChosenColor':
              return 'Prevent all damage that sources of the chosen color would deal to enchanted creature.';
            case 'preventAndUntargetableByArtifacts':
              return "Prevent all damage that artifacts would deal to enchanted creature, and it can't be the target of abilities from artifacts.";
            case 'protectionFromEachColorYouControl':
              return 'Enchanted creature has protection from each color among permanents you control.';
            case 'protectionFromOxen':
              return 'Enchanted creature has protection from Oxen.';
            case 'emergenceIndestructibleSacShield':
              return 'Enchanted permanent has indestructible.';
            default:
              return 'Prevent all damage that would be dealt to enchanted creature.';
          }
        }
        case 'polymorphOrCopyHost': {
          switch (effect.polyKind) {
            case 'copyChosenCreature':
              return 'Enchanted creature is a copy of the chosen creature.';
            case 'colorlessClueArtifact':
              return 'Enchanted permanent is a colorless Clue artifact and loses all other card types and abilities.';
            case 'colorlessLandTapC':
              return 'Enchanted permanent is a colorless land with "{T}: Add {C}" and loses all other card types and abilities.';
            case 'vehicleCrew5':
              return 'Enchanted permanent is a Vehicle artifact with crew 5 and loses all other abilities.';
            case 'solRing':
              return 'Enchanted permanent is a colorless Sol Ring artifact with "{T}: Add {C}{C}" and loses all other abilities.';
            case 'loseLandTypesTapCOrPayLifeAny':
              return 'Enchanted land loses all land types and abilities and has "{T}: Add {C}" and "{T}, Pay 1 life: Add one mana of any color."';
            case 'construct55':
              return 'Enchanted permanent is a 5/5 colorless Construct artifact creature and loses all other abilities.';
            case 'turtle01CantAttack':
              return "Enchanted creature loses all abilities and is a blue Turtle with base power and toughness 0/1 that can't attack.";
            case 'faceDownCantTurnFaceUp':
              return "Enchanted creature is face down and can't be turned face up.";
            case 'unstickerifyLock':
              return 'Enchanted permanent loses all stickers and abilities.';
            default:
              return 'Enchanted permanent loses all abilities.';
          }
        }
        case 'costDiscountOrAltCast': {
          switch (effect.discountKind) {
            case 'equipAndAuraTargetingHostCost3Less':
              return 'Aura spells and equip abilities that target enchanted creature cost {3} less.';
            case 'morbidCost3Less':
              return 'This spell costs {3} less to cast if a creature died this turn.';
            case 'cost1LessIfTargetingFlying':
              return 'This spell costs {1} less to cast if it targets a creature with flying.';
            case 'flashIfTargetingCommander':
              return 'You may cast this spell as though it had flash if it targets a commander.';
            case 'flashIfTeamwork':
              return 'You may cast this spell as though it had flash.';
            case 'surgeAltCost':
              return 'Surge (You may cast this spell for its surge cost if you or a teammate has cast another spell this turn.)';
            case 'plotAltCost':
              return 'Plot (You may pay the plot cost and exile this card from your hand. Cast it as a sorcery on a later turn without paying its mana cost.)';
            case 'enchantedCardInHandCost1Less':
              return 'Spells you cast cost {1} less to cast.';
            case 'giftCardPromise':
              return 'Gift a card (You may promise an opponent a gift as you cast this spell. If you do, they draw a card before its other effects.)';
            default:
              return 'This spell costs {1} less to cast.';
          }
        }
        case 'enchantedLandOrHostLock':
          return effect.lockKind === 'cantBeBeamedUp'
            ? "Enchanted permanent can't be beamed up."
            : "Enchanted creature doesn't untap during its controller's untap step while this Aura has a counter on it.";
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
