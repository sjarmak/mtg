/**
 * Pareto 36D general CR-faithful effect family covering top single-blocker
 * clusters in `attachment.aura`, `trigger.step`, and `choice.modal`:
 * - `pareto36dAuraHostAction`: CR 303.4 / 603.2 / 602.2 generalized Aura ETB,
 *   dies/leaves, combat/attack/damage, targeted, upkeep/end-step, land-mana,
 *   and Aura-activated actions referencing the enchanted host, its controller,
 *   its owner, or the Aura itself.
 * - `pareto36dStepTriggerAction`: CR 603.2 / 603.4 / 500–514 generalized
 *   beginning-of-step triggers across upkeep, draw, first main, combat,
 *   postcombat main, end step, and delayed next-end-step resolutions
 *   (Sanctuary color-pair checks, Oath opponent comparisons, Court monarch
 *   upgrades, Odric/Concerted/Akroma keyword sharing, discover/impulse,
 *   polymorph/reanimate/sacrifice chains, and counter/resource scaling).
 * - `pareto36dModalOrChoiceAction`: CR 700.2 / 608.2d generalized modal bullet
 *   bodies and "Choose ..." spell, trigger, activated, and Saga chapter
 *   resolutions.
 */
import { z } from 'zod';
import { COUNTER_DECLARATIONS, CounterKindSchema } from '../counters';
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

function formatSigned(n: number): string {
  return n < 0 ? String(n) : `+${String(n)}`;
}

function cap(s: string): string {
  return s.length === 0 ? s : s[0]!.toUpperCase() + s.slice(1);
}

function withIndefiniteArticle(noun: string): string {
  return /^[aeiou]/iu.test(noun) ? `an ${noun}` : `a ${noun}`;
}

const ALL_36D_TARGETS = [
  'anyTarget',
  'targetCreature',
  'targetCreatureYouControl',
  'targetCreatureYouDontControl',
  'targetCreatureOpponentControls',
  'targetPlayer',
  'targetOpponent',
  'targetPlayerOrPlaneswalker',
  'targetPermanent',
  'targetNonlandPermanentOpponentControls',
  'targetNonlandPermanentYouDontControl',
  'targetPermanentYouControl',
  'targetPermanentOpponentControls',
  'targetPermanentYouDontControl',
  'targetArtifactOrEnchantment',
  'targetArtifactYouControl',
  'targetArtifactYouDontControl',
  'targetCardInYourGraveyard',
  'targetCardInAGraveyard',
  'targetCardInOpponentsGraveyard',
  'noTarget',
] as const;

export const pareto36dAuraStepEntryFamily = [
  /**
   * 1. CR 303.4 / 603.2 / 602.2: Generalized Aura host, graveyard, combat,
   * upkeep/end-step, and Aura-activated actions.
   */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto36dAuraHostAction'),
      mode: z.enum([
        // Host death / graveyard / leaves-battlefield payoffs
        'returnHostToBattlefield',
        'returnHostToHandAndMayPayReturnAura',
        'returnAuraToOwnerHand',
        'returnAuraFromGyToHand',
        'createTokensOnAuraGy',
        'payToScryAndDraw',
        'surveilOnHostDies',
        'drawPerAuraCounter',
        'damagePerAuraCounter',
        'loseLifePerAuraCounter',
        'lookTopHostPowerPickOne',
        'millHostPowerReturnAuraAndCreature',
        'returnAuraAttachedToRandomCreature',
        'sacrificeHost',
        'destroyHost',
        'exileHost',
        'exileHostTopEqualPowerCastable',
        // ETB & host utility
        'tapHost',
        'tapHostIfKicked',
        'tapHostAndPutCounters',
        'untapHostAndGrantHexproof',
        'hostFightsTarget',
        'drawPerControlledAuraOnCreature',
        'drawIfHostGreatestPower',
        'discover',
        'becomeMonarch',
        'damageHost',
        'putCountersOnHost',
        'putCounterOnTarget',
        'exileTargetUntilAuraLeaves',
        'exileCreatureCopyUntilAuraLeaves',
        'gainControlTargetUntilAuraLeaves',
        'reanimateAurasEquipmentToHost',
        'earthbindDamageAndLoseFlying',
        'tapUpToTwoOpponentsCreatures',
        'attachAuraToTriggeringCreature',
        'attachAuraToTargetCreature',
        // Host combat / attack / damage / targeted triggers
        'impetusAttackPumpOthers',
        'impetusAttackDrain',
        'impetusAttackTreasure',
        'impetusAttackCounters',
        'hostDealsDamageDraw',
        'hostDealsDamageDiscard',
        'hostDealsDamageAddMana',
        'hostDealsDamageConnive',
        'hostDealsDamageCreateTokens',
        'hostAttackSearchLand',
        'hostAttackRevealAura',
        'hostAttackAttachEquipment',
        'hostAttackReanimateDefendingGy',
        'hostAttackDamageDefendingHandSize',
        'hostAttackAloneScaleNonland',
        'hostBlocksDestroyOtherAtEoc',
        'hostBlocksOtherGainsFirstStrike',
        'hostDealsDamageGainControlUntilLeaves',
        'hostBecomesTargetedControllerGainsControl',
        'hostBecomesTargetedSacrificeAura',
        'hostBecomesTargetedExileHost',
        'hostUntappedCountersLifeDraw',
        'creatureDealtDamageByHostDiesPutCounter',
        'hostCreateFoodOnAttack',
        // Upkeep / end-step / land / Aura activations
        'animateEnchantedLandUntilEot',
        'pumpHostUntilEot',
        'hostCantBlockUntilEot',
        'phaseOutHost',
        'putHostThirdFromTop',
        'setHostCreatureTypeUntilEot',
        'destroyTargetEnchantment',
        'putAuraCounter',
        'removeAuraCounterPreventDamage',
        'removeHostCounter',
        'sacrificeHostPumpTeam',
        'upkeepHostControllerPayOrDamage',
        'upkeepHostControllerPayOrDamageAndTap',
        'upkeepHostControllerDiscardToUntap',
        'upkeepRevealTopLandDestroyElsePump',
        'upkeepSacrificeHostUnlessPay',
        'upkeepExileHostUnlessPayLife',
        'upkeepSacrificeCreature',
        'upkeepCounterIfAttackedElseRemove',
        'endStepDestroyHostIfDidntAttack',
        'endStepSacrificeAuraIfDidntAttack',
        'endStepSacrificeAuraUnlessVoid',
        'addAdditionalLandMana',
        'untapHost',
        'untapTargetPermanent',
        'hostRegenerate',
        'holdForRansomRelease',
        'quietDisrepairModal',
        'hostDealsDamageToTarget',
        'bolster',
      ]),
      amount: z.int().min(0).max(20).optional(),
      power: z.int().min(-10).max(20).optional(),
      toughness: z.int().min(-10).max(20).optional(),
      life: z.int().min(1).max(20).optional(),
      scry: z.int().min(1).max(10).optional(),
      counter: CounterKindSchema.optional(),
      manaCost: ManaCostSchema.optional(),
      manaColor: ColorSchema.optional(),
      colors: z.array(ColorSchema).max(5).optional(),
      subtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).max(3).optional(),
      keywords: z.array(KeywordSchema).max(4).optional(),
      grantableKeywords: z.array(GrantableKeywordSchema).max(4).optional(),
      tapped: z.literal(true).optional(),
      underYourControl: z.literal(true).optional(),
      withPlusOneCounter: z.literal(true).optional(),
      cantRegenerate: z.literal(true).optional(),
      may: z.literal(true).optional(),
      chosenColor: z.literal(true).optional(),
      anyColor: z.literal(true).optional(),
      pumpActivatedMana: ManaCostSchema.optional(),
      maxToughness: z.int().min(1).max(20).optional(),
      target: TargetSpecSchema.optional(),
    }),
    render: (effect, ctx) => {
      const n = effect.amount ?? 1;
      const p = effect.power ?? 1;
      const t = effect.toughness ?? 1;
      const counterLabel =
        effect.counter !== undefined ? COUNTER_DECLARATIONS[effect.counter].printName : '+1/+1';
      switch (effect.mode) {
        case 'returnHostToBattlefield': {
          const ctrl = effect.underYourControl === true ? 'under your control' : "under its owner's control";
          const tap = effect.tapped === true ? ' tapped' : '';
          const ctr = effect.withPlusOneCounter === true ? ' with a +1/+1 counter on it' : '';
          return `Return enchanted creature to the battlefield${tap} ${ctrl}${ctr}.`;
        }
        case 'returnHostToHandAndMayPayReturnAura':
          return `Return enchanted creature to its owner's hand. If you do, you may pay ${effect.manaCost ? formatManaCost(effect.manaCost) : '{U}{U}{U}'} to return this Aura to its owner's hand.`;
        case 'returnAuraToOwnerHand':
          return "Return this Aura to its owner's hand.";
        case 'returnAuraFromGyToHand':
          return `${effect.may === true ? 'You may return' : 'Return'} this card from your graveyard to your hand.`;
        case 'createTokensOnAuraGy': {
          const cols =
            effect.colors && effect.colors.length > 0
              ? effect.colors.map((c) => COLOR_WORDS[c]).join(' and ')
              : 'green';
          const sub = (effect.subtypes ?? ['Wolf']).join(' ');
          return `Create ${numberWord(n)} ${String(p)}/${String(t)} ${cols} ${sub} creature token${n === 1 ? '' : 's'}.`;
        }
        case 'payToScryAndDraw':
          return `You may pay ${effect.manaCost ? formatManaCost(effect.manaCost) : '{1}'}. If you do, scry ${String(effect.scry ?? 1)}, then draw a card.`;
        case 'surveilOnHostDies':
          return `Surveil ${String(n)}.`;
        case 'drawPerAuraCounter':
          return `Draw a card for each ${counterLabel} counter on this Aura.`;
        case 'damagePerAuraCounter':
          return `This Aura deals X damage to ${effect.target ? ctx.who(effect.target) : 'any target'}, where X is the number of ${counterLabel} counters on this Aura.`;
        case 'loseLifePerAuraCounter':
          return `You lose ${String(n)} life for each ${counterLabel} counter on this Aura.`;
        case 'lookTopHostPowerPickOne':
          return 'Look at the top X cards of your library, where X is enchanted creature’s power. Put one of those cards into your hand and the rest on the bottom of your library in a random order.';
        case 'millHostPowerReturnAuraAndCreature':
          return "Mill cards equal to enchanted creature's power. Return this Aura to its owner's hand and up to one creature card milled this way to the battlefield under your control.";
        case 'returnAuraAttachedToRandomCreature':
          return 'Choose a creature at random this Aura can enchant. Return this Aura to the battlefield attached to that creature.';
        case 'sacrificeHost':
          return "Enchanted permanent's controller sacrifices it.";
        case 'destroyHost':
          return effect.cantRegenerate === true
            ? "Destroy enchanted creature. It can't be regenerated."
            : 'Destroy enchanted creature.';
        case 'exileHost':
          return 'Exile enchanted creature.';
        case 'exileHostTopEqualPowerCastable':
          return "Exile cards equal to enchanted creature's power from the top of its owner's library. You may cast spells from among those cards using mana of any type.";
        case 'tapHost':
          return 'Tap enchanted permanent.';
        case 'tapHostIfKicked':
          return 'If this Aura was kicked, tap enchanted creature.';
        case 'tapHostAndPutCounters':
          return `Tap enchanted creature and put ${numberWord(n)} ${counterLabel} counter${n === 1 ? '' : 's'} on it.`;
        case 'untapHostAndGrantHexproof':
          return 'Untap enchanted creature. It gains hexproof until end of turn.';
        case 'hostFightsTarget':
          return `Enchanted creature fights ${effect.target ? ctx.who(effect.target) : 'up to one target creature an opponent controls'}.`;
        case 'drawPerControlledAuraOnCreature':
          return "Draw a card for each Aura you control that's attached to a creature.";
        case 'drawIfHostGreatestPower':
          return 'If enchanted permanent is a creature with the greatest power among creatures on the battlefield, draw a card.';
        case 'discover':
          return `Discover ${String(n)}.`;
        case 'becomeMonarch':
          return 'You become the monarch.';
        case 'damageHost':
          return `This Aura deals ${String(n)} damage to enchanted creature.`;
        case 'putCountersOnHost':
          return `Put ${numberWord(n)} ${counterLabel} counter${n === 1 ? '' : 's'} on enchanted creature.`;
        case 'putCounterOnTarget':
          return `Put ${numberWord(n)} ${counterLabel} counter${n === 1 ? '' : 's'} on ${effect.target ? ctx.who(effect.target) : 'target creature you control'}.`;
        case 'exileTargetUntilAuraLeaves':
          return `Exile ${effect.target ? ctx.who(effect.target) : "target nonland permanent you don't control"} until this Aura leaves the battlefield.`;
        case 'exileCreatureCopyUntilAuraLeaves':
          return `Exile ${effect.target ? ctx.who(effect.target) : 'up to one target creature'} until this Aura leaves the battlefield. Enchanted creature becomes a copy of it.`;
        case 'gainControlTargetUntilAuraLeaves':
          return `Gain control of ${effect.target ? ctx.who(effect.target) : 'target nonland permanent'} for as long as this Aura remains on the battlefield.`;
        case 'reanimateAurasEquipmentToHost':
          return 'Return any number of Aura and Equipment cards from your graveyard to the battlefield attached to enchanted creature.';
        case 'earthbindDamageAndLoseFlying':
          return `If enchanted creature has flying, this Aura deals ${String(n)} damage to it and it loses flying.`;
        case 'tapUpToTwoOpponentsCreatures':
          return `Tap ${effect.target ? ctx.who(effect.target) : "up to two target creatures you don't control"}.`;
        case 'attachAuraToTriggeringCreature':
          return `${effect.manaCost ? `You may pay ${formatManaCost(effect.manaCost)}. If you do, attach` : 'Attach'} this Aura to that creature.`;
        case 'attachAuraToTargetCreature':
          return `Attach this Aura to ${effect.target ? ctx.who(effect.target) : 'target creature'}.`;
        case 'impetusAttackPumpOthers':
          return `Each other attacking creature gets ${formatSigned(p)}/${formatSigned(t)} until end of turn.`;
        case 'impetusAttackDrain':
          return `Enchanted creature's controller loses ${String(n)} life and you gain ${String(effect.life ?? n)} life.`;
        case 'impetusAttackTreasure':
          return 'You create a Treasure token.';
        case 'impetusAttackCounters':
          return `Put ${numberWord(n)} ${counterLabel} counter${n === 1 ? '' : 's'} on enchanted creature.`;
        case 'hostDealsDamageDraw':
          return `${effect.may === true ? 'You may draw' : 'Draw'} ${numberWord(n)} card${n === 1 ? '' : 's'}.`;
        case 'hostDealsDamageDiscard':
          return `That player discards ${numberWord(n)} card${n === 1 ? '' : 's'}.`;
        case 'hostDealsDamageAddMana':
          return `Add mana of color ${effect.manaColor ?? 'G'} equal to the damage dealt.`;
        case 'hostDealsDamageConnive':
          return 'Enchanted creature connives.';
        case 'hostDealsDamageCreateTokens': {
          const cols =
            effect.colors && effect.colors.length > 0
              ? effect.colors.map((c) => COLOR_WORDS[c]).join(' and ')
              : 'green';
          const sub = (effect.subtypes ?? ['Squirrel']).join(' ');
          return `Enchanted creature's controller creates ${String(p)}/${String(t)} ${cols} ${sub} creature tokens equal to the damage dealt.`;
        }
        case 'hostAttackSearchLand':
          return 'You may search your library for a land card, put it onto the battlefield tapped, then shuffle.';
        case 'hostAttackRevealAura':
          return 'Reveal cards from the top of your library until you reveal an Aura card. Put it onto the battlefield or into your hand, and the rest on the bottom.';
        case 'hostAttackAttachEquipment':
          return 'Attach any number of Equipment you control to enchanted creature.';
        case 'hostAttackReanimateDefendingGy':
          return `Put ${effect.target ? ctx.who(effect.target) : "target creature card from defending player's graveyard"} onto the battlefield under your control tapped and attacking.`;
        case 'hostAttackDamageDefendingHandSize':
          return 'Enchanted creature deals damage to defending player equal to the number of cards in their hand.';
        case 'hostAttackAloneScaleNonland':
          return 'Enchanted creature gets +X/+X until end of turn, where X is the number of nonland permanents you control.';
        case 'hostBlocksDestroyOtherAtEoc':
          return 'Destroy the other creature at end of combat.';
        case 'hostBlocksOtherGainsFirstStrike':
          return 'The other creature gains first strike until end of turn.';
        case 'hostDealsDamageGainControlUntilLeaves':
          return 'Gain control of the other creature for as long as this Aura remains on the battlefield.';
        case 'hostBecomesTargetedControllerGainsControl':
          return "That spell or ability's controller gains control of enchanted creature.";
        case 'hostBecomesTargetedSacrificeAura':
          return 'Sacrifice this Aura.';
        case 'hostBecomesTargetedExileHost':
          return 'Exile enchanted creature.';
        case 'hostUntappedCountersLifeDraw':
          return `Put ${numberWord(n)} +1/+1 counters on enchanted creature, then gain ${String(effect.life ?? 2)} life and draw a card.`;
        case 'creatureDealtDamageByHostDiesPutCounter':
          return `Put ${numberWord(n)} +1/+1 counter${n === 1 ? '' : 's'} on enchanted creature.`;
        case 'hostCreateFoodOnAttack':
          return 'Create a Food token.';
        case 'animateEnchantedLandUntilEot': {
          const cols =
            effect.colors && effect.colors.length > 0
              ? effect.colors.map((c) => COLOR_WORDS[c]).join(' and ')
              : 'colorless';
          const sub = (effect.subtypes ?? ['Spirit']).join(' ');
          const kw =
            effect.keywords && effect.keywords.length > 0
              ? ` with ${effect.keywords.map((k) => KEYWORD_PRINT_NAMES[k]).join(' and ')}`
              : '';
          return `Until end of turn, enchanted land becomes a ${String(p)}/${String(t)} ${cols} ${sub} creature${kw}. It's still a land.`;
        }
        case 'pumpHostUntilEot':
          return `Enchanted creature gets ${formatSigned(p)}/${formatSigned(t)} until end of turn.`;
        case 'hostCantBlockUntilEot':
          return "Enchanted creature can't block this turn.";
        case 'phaseOutHost':
          return 'Enchanted creature phases out.';
        case 'putHostThirdFromTop':
          return "Put enchanted creature into its owner's library third from the top.";
        case 'setHostCreatureTypeUntilEot':
          return 'Enchanted creature becomes the creature type of your choice until end of turn.';
        case 'destroyTargetEnchantment':
          return `Destroy ${effect.target ? ctx.who(effect.target) : 'target enchantment'}.`;
        case 'putAuraCounter':
          return `${effect.may === true ? 'You may put' : 'Put'} ${withIndefiniteArticle(counterLabel)} counter on this Aura.`;
        case 'removeAuraCounterPreventDamage':
          return `Prevent the next ${String(n)} damage that would be dealt to enchanted creature this turn.`;
        case 'removeHostCounter':
          return `Remove ${withIndefiniteArticle(counterLabel)} counter from enchanted creature.`;
        case 'sacrificeHostPumpTeam':
          return `Creatures you control get ${formatSigned(p)}/${formatSigned(t)} until end of turn.`;
        case 'upkeepHostControllerPayOrDamage':
          return `Enchanted permanent's controller may pay mana. This Aura deals ${String(n)} damage to that player, reduced by the mana paid.`;
        case 'upkeepHostControllerPayOrDamageAndTap':
          return `Enchanted creature's controller may pay ${effect.manaCost ? formatManaCost(effect.manaCost) : '{3}'}. If they don't, this Aura deals ${String(n)} damage to them and tap enchanted creature.`;
        case 'upkeepHostControllerDiscardToUntap':
          return "Enchanted creature's controller may discard a card at random. If they do, untap enchanted creature.";
        case 'upkeepRevealTopLandDestroyElsePump':
          return `Enchanted creature's controller reveals the top card of their library. If it's a land card, destroy enchanted creature. Otherwise, it gets ${formatSigned(p)}/${formatSigned(t)} until end of turn.`;
        case 'upkeepSacrificeHostUnlessPay':
          return 'Sacrifice enchanted permanent unless its controller pays its mana cost.';
        case 'upkeepExileHostUnlessPayLife':
          return `Exile enchanted creature unless its controller pays ${String(effect.life ?? 2)} life.`;
        case 'upkeepSacrificeCreature':
          return 'Sacrifice a creature.';
        case 'upkeepCounterIfAttackedElseRemove':
          return 'Put a +1/+1 counter on enchanted creature if it attacked or blocked since your last upkeep. Otherwise, remove a +1/+1 counter from it.';
        case 'endStepDestroyHostIfDidntAttack':
          return "Destroy enchanted creature if it didn't attack this turn.";
        case 'endStepSacrificeAuraIfDidntAttack':
          return "If you didn't attack with a creature this turn, sacrifice this Aura.";
        case 'endStepSacrificeAuraUnlessVoid':
          return 'Sacrifice this Aura unless a nonland permanent left the battlefield this turn.';
        case 'addAdditionalLandMana':
          return effect.chosenColor === true
            ? 'Its controller adds an additional one mana of the chosen color.'
            : 'Its controller adds an additional one mana of any color.';
        case 'untapHost':
          return 'Untap enchanted creature.';
        case 'untapTargetPermanent':
          return `Untap ${effect.target ? ctx.who(effect.target) : 'target permanent'}.`;
        case 'hostRegenerate':
          return 'Regenerate enchanted creature.';
        case 'holdForRansomRelease':
          return "This Aura's controller sacrifices it and draws a card.";
        case 'quietDisrepairModal':
          return 'Destroy enchanted permanent or you gain 2 life.';
        case 'hostDealsDamageToTarget':
          return `Enchanted creature deals ${String(n)} damage to ${effect.target ? ctx.who(effect.target) : 'target creature'}.`;
        case 'bolster':
          return `Bolster ${String(n)}.`;
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [...ALL_36D_TARGETS],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /**
   * 2. CR 603.2 / 603.4 / 500–514: Generalized beginning-of-step triggers
   * across upkeep, draw, first main, combat, postcombat main, end step, and
   * delayed next-end-step resolutions.
   */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto36dStepTriggerAction'),
      mode: z.enum([
        // Cycles: Sanctuaries, Oaths, Courts, Keyword-sharing
        'sanctuaryColorPair',
        'oathCompareOpponents',
        'courtMonarchUpkeep',
        'combatShareKeywords',
        'akromaKeywordBuff',
        // Discover / top-of-library / impulse / reveal
        'stepDiscover',
        'stepImpulseExileOpponentsTop',
        'stepPostcombatLookTopLossExile',
        'stepUpkeepRevealTopAllCreaturesToBf',
        'stepUpkeepRevealTopPermanentToBf',
        'stepUpkeepExileTopGreaterMvExtraTurn',
        'stepUpkeepTripleTriad',
        'stepUpkeepProtectionRacket',
        'stepUpkeepPreferredSelection',
        'stepUpkeepShapeshifterMarrow',
        'stepUpkeepFreeCastFromHandOrScry',
        'stepUpkeepAetherRift',
        'stepUpkeepRandomOpponentImpulse',
        'stepCombatFreeCastInstantSorcery',
        'stepEndLookTopArtifactEntered',
        // Reanimation / sacrifice-chains / blink / board wipes
        'stepEndReturnCreatureLessPowerFinality',
        'stepEndPayReturnMvLifeGained',
        'stepCombatReturnSubtypeFinality',
        'stepUpkeepReturnCreatureHasteExileEot',
        'stepEndExileNontokensReturnNextUpkeep',
        'stepEndSacrificeToPolymorph',
        'stepEndSacrificeToLookTopPutCreature',
        'stepEndSacrificeEnchantmentTutorCreature',
        'stepEndReturnPermanentSacSameType',
        'stepEndBraidsSacrifice',
        'stepUpkeepSacrificeUnlessLands',
        'stepEndDestroyAllSubtype',
        'stepEndDamageUnlessSacrifice',
        'stepUpkeepDefenseOfTheHeart',
        'stepEndPutSubtypeFromHandIfCounters',
        'stepUpkeepPutExiledCreatureFinality',
        'stepCombatSacrificeOtherPumpTrample',
        'stepCombatMillThresholdPump',
        'stepFirstMainSacrificeNameDiscard',
        'stepEndSurveilThresholdDrain',
        'stepEndAssimilateGraveyardCreature',
        // Counters / scaling / copy / combat-control / resources
        'stepUpkeepDescentCountersTreasureDamage',
        'stepUpkeepPutCounterSetPtAndFlying',
        'stepUpkeepFloodCounterIsland',
        'stepUpkeepMoveCounterOntoSelf',
        'stepUpkeepCoinFlipCounter',
        'stepEndDealtDamageCounter',
        'stepFirstMainCounterAddMana',
        'stepFirstMainOpponentCounterMana',
        'stepUpkeepMillLibraryEmptyRefill',
        'stepUpkeepMayaelAria',
        'stepUpkeepDragonColorsWin',
        'stepUpkeepTargetPowerPumpSacEot',
        'stepCombatProftDrawnCounters',
        'stepCombatBecomeCopy',
        'stepCombatVesuvanDrifter',
        'stepCombatDiscardDrawOnDamage',
        'stepCombatTapTwoPumpGoad',
        'stepCombatAlacrianMountVehicle',
        'stepCombatLifeAboveStartingTeamPump',
        'stepCombatWebOfInertia',
        'stepCombatChampionsTax',
        'stepCombatPeaceInOurTime',
        'stepPostcombatExtraBeginningPhase',
        'stepPostcombatDrawLosePerDamagedOpponent',
        'stepEndPayMillPerSubtype',
        'stepEndBookwormDrawDiscard',
        'stepEndEmergentAnimate',
        'stepEndPalantirInfluence',
        'stepEndParkerLuckReveal',
        'stepUpkeepCreepingDread',
        'stepUpkeepLavabrinkDoom',
        'stepUpkeepExchangeControl',
        'stepUpkeepMalignantDrawDamage',
        'stepEndDesolationLandSac',
        'stepEndMagmaticCoreDamage',
        'stepFirstMainTapToTransform',
        'stepFirstMainPayToTransform',
        'stepOpponentUpkeepEmptyHandDamage',
        'stepOpponentUpkeepExileNextDraw',
        'stepDrawStepSylvanLibrary',
        'stepUpkeepHedronAlignment',
        'stepDelayedExileGy',
        'stepDelayedReturnCard',
        'stepDelayedSacrificeTokens',
      ]),
      amount: z.int().min(0).max(20).optional(),
      secondaryAmount: z.int().min(0).max(20).optional(),
      power: z.int().min(-10).max(20).optional(),
      toughness: z.int().min(-10).max(20).optional(),
      colorA: ColorSchema.optional(),
      colorB: ColorSchema.optional(),
      manaColor: ColorSchema.optional(),
      manaCost: ManaCostSchema.optional(),
      counter: CounterKindSchema.optional(),
      subtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      subtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).max(5).optional(),
      keywords: z.array(GrantableKeywordSchema).max(15).optional(),
      sanctuaryKind: z.enum(['damage', 'loot', 'pump']).optional(),
      oathKind: z.enum(['druids', 'ghouls', 'lieges', 'mages', 'scholars']).optional(),
      courtKind: z.enum(['cunning', 'ardenvale', 'locthwain']).optional(),
      fromGraveyard: z.literal(true).optional(),
      copyVariant: z.enum(['facetaker', 'gogo', 'aurora']).optional(),
      target: TargetSpecSchema.optional(),
    }),
    render: (effect, ctx) => {
      const n = effect.amount ?? 1;
      const p = effect.power ?? 1;
      const t = effect.toughness ?? 1;
      switch (effect.mode) {
        case 'sanctuaryColorPair': {
          const cA = COLOR_WORDS[effect.colorA ?? 'W'];
          const cB = COLOR_WORDS[effect.colorB ?? 'U'];
          if (effect.sanctuaryKind === 'damage') {
            return `If you control a ${cA} or ${cB} permanent, this enchantment deals 1 damage to any target. If you control both a ${cA} permanent and a ${cB} permanent, it deals 2 damage instead.`;
          }
          if (effect.sanctuaryKind === 'loot') {
            return `If you control a ${cA} or ${cB} permanent, you may draw a card, then discard a card. If you control both a ${cA} permanent and a ${cB} permanent, you may draw two cards, then discard a card instead.`;
          }
          return `If you control a ${cA} or ${cB} permanent, target creature gets +1/+1 until end of turn. If you control both a ${cA} permanent and a ${cB} permanent, that creature gets +2/+2 until end of turn instead.`;
        }
        case 'oathCompareOpponents': {
          switch (effect.oathKind) {
            case 'ghouls':
              return 'That player chooses target player whose graveyard has fewer creature cards in it than theirs does and is their opponent. The first player may return a creature card from their graveyard to their hand.';
            case 'lieges':
              return 'That player chooses target player who controls more lands than they do and is their opponent. The first player may search their library for a basic land card, put that card onto the battlefield, then shuffle.';
            case 'mages':
              return 'That player chooses target player who has more life than they do and is their opponent. The first player may have this enchantment deal 1 damage to that player.';
            case 'scholars':
              return 'That player chooses target player who has more cards in hand than they do and is their opponent. The first player may discard their hand and draw three cards.';
            case 'druids':
            default:
              return 'That player chooses target player who controls more creatures than they do and is their opponent. The first player may reveal cards from the top of their library until they reveal a creature card. If the first player does, that player puts that card onto the battlefield and all other cards revealed this way into their graveyard.';
          }
        }
        case 'courtMonarchUpkeep': {
          switch (effect.courtKind) {
            case 'ardenvale':
              return "Return target permanent card with mana value 3 or less from your graveyard to your hand. If you're the monarch, return it to the battlefield instead.";
            case 'locthwain':
              return "Exile the top card of target opponent's library. You may play that card for as long as it remains exiled, and mana of any type can be spent to cast that spell. If you're the monarch, you may cast it without paying its mana cost.";
            case 'cunning':
            default:
              return "Any number of target players each mill two cards. If you're the monarch, each of those players mills ten cards instead.";
          }
        }
        case 'combatShareKeywords': {
          const kwList = (effect.keywords ?? ['flying']).map((k) => GRANTABLE_KEYWORD_PRINT_NAMES[k]);
          const first = kwList[0] ?? 'flying';
          const rest = kwList.slice(1);
          return rest.length === 0
            ? `Creatures you control gain ${first} until end of turn if a creature you control has ${first}.`
            : `Creatures you control gain ${first} until end of turn if a creature you control has ${first}. The same is true for ${rest.slice(0, -1).join(', ')}${rest.length > 1 ? ', and ' : ''}${rest[rest.length - 1]!}.`;
        }
        case 'akromaKeywordBuff':
          return 'Until end of turn, each other creature you control gets +1/+1 if it has flying, +1/+1 if it has first strike, and so on for double strike, deathtouch, haste, hexproof, indestructible, lifelink, menace, protection, reach, trample, vigilance, and partner.';
        case 'stepDiscover':
          return `Discover ${String(n)}.`;
        case 'stepImpulseExileOpponentsTop':
          return "Exile the top card of each opponent's library. Until end of turn, you may cast spells from among them using mana of any color.";
        case 'stepPostcombatLookTopLossExile':
          return 'Look at the top X cards of your library, where X is the life opponents lost this turn. Exile one to play this turn.';
        case 'stepUpkeepRevealTopAllCreaturesToBf':
          return "Each player reveals the top card of their library. If all are creature cards, put them onto the battlefield under their owners' control.";
        case 'stepUpkeepRevealTopPermanentToBf':
          return "Active player reveals the top card of their library. If it's a permanent card, they may put it onto the battlefield.";
        case 'stepUpkeepExileTopGreaterMvExtraTurn':
          return 'Each player exiles the top card of their library. The player who exiled the greatest mana value takes an extra turn.';
        case 'stepUpkeepTripleTriad':
          return 'Each player exiles the top card of their library. You may play yours and each card with lesser mana value without paying their mana costs this turn.';
        case 'stepUpkeepProtectionRacket':
          return 'For each opponent, reveal your top card; they may pay life equal to its mana value to exile it, else put it into your hand.';
        case 'stepUpkeepPreferredSelection':
          return 'Look at the top two cards of your library. You may sacrifice this enchantment and pay mana to put one into your hand, else put one on the bottom.';
        case 'stepUpkeepShapeshifterMarrow':
          return "Active opponent reveals their top card. If it's a creature card, put it into their graveyard and this becomes a copy of it.";
        case 'stepUpkeepFreeCastFromHandOrScry':
          return "You may cast a permanent spell from your hand with mana value equal to 1 plus the greatest among other permanents you control for free. If you don't, scry 1.";
        case 'stepUpkeepAetherRift':
          return 'Discard a card at random. If a creature card was discarded, return it to the battlefield unless any player pays 5 life.';
        case 'stepUpkeepRandomOpponentImpulse':
          return 'Choose an opponent at random and exile the top card of their library; you may play it this turn and its owner loses life equal to its mana value when cast.';
        case 'stepCombatFreeCastInstantSorcery':
          return 'You may cast an instant or sorcery spell with mana value X or less from your hand without paying its mana cost.';
        case 'stepEndLookTopArtifactEntered':
          return 'If an artifact entered under your control this turn, look at the top two cards of your library, put one into your hand and the other into your graveyard.';
        case 'stepEndReturnCreatureLessPowerFinality':
          return `You may return ${effect.target ? ctx.who(effect.target) : 'target creature card'} with lesser power from your graveyard to the battlefield with a finality counter.`;
        case 'stepEndPayReturnMvLifeGained':
          return `You may pay ${effect.manaCost ? formatManaCost(effect.manaCost) : '{1}{W}'}. When you do, return ${effect.target ? ctx.who(effect.target) : 'target creature card'} with mana value up to life gained this turn to the battlefield.`;
        case 'stepCombatReturnSubtypeFinality':
          return `You may return target ${effect.subtype ?? 'Pirate'} creature card from your graveyard to the battlefield as a ${String(p)}/${String(t)} with a finality counter and haste until end of turn.`;
        case 'stepUpkeepReturnCreatureHasteExileEot':
          return `You may return ${effect.target ? ctx.who(effect.target) : 'target creature card'} from your graveyard to the battlefield with haste; exile it at next end step.`;
        case 'stepEndExileNontokensReturnNextUpkeep':
          return 'Exile any number of nontoken artifacts and creatures you control and return them at your next upkeep.';
        case 'stepEndSacrificeToPolymorph':
          return 'You may sacrifice a permanent to reveal from the top of your library until a matching card and put it onto the battlefield.';
        case 'stepEndSacrificeToLookTopPutCreature':
          return 'You may sacrifice a creature. If you do, look at top X cards equal to its mana value and put a creature card onto the battlefield.';
        case 'stepEndSacrificeEnchantmentTutorCreature':
          return 'You may sacrifice another enchantment to search your library for a creature card with mana value 1 greater and put it onto the battlefield.';
        case 'stepEndReturnPermanentSacSameType':
          return `Choose ${effect.target ? ctx.who(effect.target) : 'target permanent card in your graveyard'}. You may sacrifice a permanent sharing a card type to return it to the battlefield.`;
        case 'stepEndBraidsSacrifice':
          return "You may sacrifice a permanent. Each opponent may sacrifice one sharing a card type; for each who doesn't, they lose 2 life and you draw a card.";
        case 'stepUpkeepSacrificeUnlessLands':
          return `Destroy this enchantment unless you sacrifice ${numberWord(n)} ${effect.subtype ?? 'Island'}s.`;
        case 'stepEndDestroyAllSubtype':
          return `Destroy all ${effect.subtype ?? 'Goblin'}s.`;
        case 'stepEndDamageUnlessSacrifice':
          return `${cap(effect.target ? ctx.who(effect.target) : 'target enchantment')} deals damage equal to its mana value to its controller unless they sacrifice it.`;
        case 'stepUpkeepDefenseOfTheHeart':
          return 'If an opponent controls three or more creatures, sacrifice this enchantment and put up to two creature cards from your library onto the battlefield.';
        case 'stepEndPutSubtypeFromHandIfCounters':
          return `If this permanent has ${String(n)} or more counters on it, you may put a matching creature card from your hand onto the battlefield.`;
        case 'stepUpkeepPutExiledCreatureFinality':
          return 'You may put a linked exiled creature card onto the battlefield under your control with a finality counter.';
        case 'stepCombatSacrificeOtherPumpTrample':
          return `You may sacrifice another creature. If you do, this creature gets ${formatSigned(p)}/${formatSigned(t)} and gains trample until end of turn.`;
        case 'stepCombatMillThresholdPump':
          return 'Mill a card. If four or more creature cards are in your graveyard, put a +1/+1 counter on target creature you control and it gains deathtouch until end of turn.';
        case 'stepFirstMainSacrificeNameDiscard':
          return `You may sacrifice a creature. When you do, ${effect.target ? ctx.who(effect.target) : 'target player'} reveals their hand and discards cards with a chosen nonland name.`;
        case 'stepEndSurveilThresholdDrain':
          return `Surveil ${String(n)}. If seven or more cards are in your graveyard, sacrifice this artifact, deal 2 damage to each opponent, and gain 2 life.`;
        case 'stepEndAssimilateGraveyardCreature':
          return `Assimilate ${effect.target ? ctx.who(effect.target) : 'target creature card from a graveyard'}.`;
        case 'stepUpkeepDescentCountersTreasureDamage':
          return `Put ${numberWord(n)} descent counters on this enchantment, then each player creates X Treasure tokens and takes X damage.`;
        case 'stepUpkeepPutCounterSetPtAndFlying':
          return `You may put a counter on ${effect.target ? ctx.who(effect.target) : 'target creature'}; it becomes ${String(p)}/${String(t)} with flying.`;
        case 'stepUpkeepFloodCounterIsland':
          return 'Active player puts a flood counter on a non-Island land they control; it becomes an Island.';
        case 'stepUpkeepMoveCounterOntoSelf':
          return `You may move a +1/+1 counter from ${effect.target ? ctx.who(effect.target) : 'target creature'} onto this creature.`;
        case 'stepUpkeepCoinFlipCounter':
          return 'You may flip a coin. If you win, put a +1/+1 counter on this creature; if you lose, remove one.';
        case 'stepEndDealtDamageCounter':
          return 'If this creature was dealt damage this turn, put a +0/+1 counter on it.';
        case 'stepFirstMainCounterAddMana':
          return `Put a +1/+1 counter on this creature, then add {${effect.manaColor ?? 'G'}} for each counter on it.`;
        case 'stepFirstMainOpponentCounterMana':
          return 'Active player may put a +1/+1 counter on this creature to add {C} for each counter on it.';
        case 'stepUpkeepMillLibraryEmptyRefill':
          return `Mill ${numberWord(n)} cards. If your library is empty, exile this enchantment and put five cards from your graveyard on top of your library.`;
        case 'stepUpkeepMayaelAria':
          return 'Check creature powers 5, 10, and 20 for +1/+1 counters, 10 life, and winning the game.';
        case 'stepUpkeepDragonColorsWin':
          return `For each color, put a +1/+1 counter on a ${effect.subtype ?? 'Dragon'} you control of that color; if five receive counters, you win the game.`;
        case 'stepUpkeepTargetPowerPumpSacEot':
          return `You may have ${effect.target ? ctx.who(effect.target) : 'target creature you control'} get +X/+X until end of turn where X is your creature count, then sacrifice it at end step.`;
        case 'stepCombatProftDrawnCounters':
          return `If you drew more than one card this turn, put that many minus one +1/+1 counters on ${effect.target ? ctx.who(effect.target) : 'target creature you control'}.`;
        case 'stepCombatBecomeCopy':
          return `You may have this creature become a copy of ${effect.target ? ctx.who(effect.target) : 'another target creature'} until end of turn.`;
        case 'stepCombatVesuvanDrifter':
          return 'You may reveal your top card; if it is a creature card, this becomes a copy of it with flying until end of turn.';
        case 'stepCombatDiscardDrawOnDamage':
          return 'You may discard a card to grant a creature a combat-damage draw-two trigger this turn.';
        case 'stepCombatTapTwoPumpGoad':
          return `You may tap two untapped creatures you control to give ${effect.target ? ctx.who(effect.target) : 'target creature'} ${formatSigned(p)}/${formatSigned(t)}, trample, and goad it.`;
        case 'stepCombatAlacrianMountVehicle':
          return `Choose ${effect.target ? ctx.who(effect.target) : 'up to one target Mount or Vehicle you control'}; saddle or animate it until end of turn.`;
        case 'stepCombatLifeAboveStartingTeamPump':
          return `If you have at least ${String(n)} life more than your starting life total, creatures you control get ${formatSigned(p)}/${formatSigned(t)} and gain vigilance until end of turn.`;
        case 'stepCombatWebOfInertia':
          return "Active opponent may exile a card from their graveyard; if they don't, their creatures can't attack you this turn.";
        case 'stepCombatChampionsTax':
          return "If you're the monarch, active opponent may pay mana equal to their hand size; if they don't, they can't attack you this combat.";
        case 'stepCombatPeaceInOurTime':
          return "Active player may draw a card; if they do, they can't attack this turn and put a peace counter on this enchantment.";
        case 'stepPostcombatExtraBeginningPhase':
          return 'There is an additional beginning phase after this phase.';
        case 'stepPostcombatDrawLosePerDamagedOpponent':
          return 'You draw X cards and lose X life, where X is the number of opponents dealt combat damage by matching creatures this turn.';
        case 'stepEndPayMillPerSubtype':
          return `You may pay ${effect.manaCost ? formatManaCost(effect.manaCost) : '{1}'}. When you do, ${effect.target ? ctx.who(effect.target) : 'target player'} mills cards equal to the number of ${effect.subtype ?? 'Shrine'}s you control.`;
        case 'stepEndBookwormDrawDiscard':
          return 'You may draw a card. If you do, discard a card unless a face-down permanent entered or turned face up under your control this turn.';
        case 'stepEndEmergentAnimate':
          return `If you haven't cast a spell from your hand this turn, this becomes a ${String(p)}/${String(t)} Spirit creature with flying.`;
        case 'stepEndPalantirInfluence':
          return 'Put an influence counter on this artifact and scry 2. Target opponent may have you draw a card; otherwise mill X and they lose life equal to the total mana value.';
        case 'stepEndParkerLuckReveal':
          return 'Two target players each reveal their top card, lose life equal to the other card’s mana value, and put their card into hand.';
        case 'stepUpkeepCreepingDread':
          return 'Each player discards a card; each opponent who shares a card type with yours loses 3 life.';
        case 'stepUpkeepLavabrinkDoom':
          return 'Active player adds or removes a doom counter; at three or more, sacrifice this and deal 6 damage to each creature.';
        case 'stepUpkeepExchangeControl':
          return 'You may exchange control of target nonland permanent you control and target nonland permanent an opponent controls with equal or lesser mana value.';
        case 'stepUpkeepMalignantDrawDamage':
          return 'Active opponent draws a card for each growth counter on this enchantment and takes that much damage.';
        case 'stepEndDesolationLandSac':
          return 'Each player who tapped a land for mana this turn sacrifices a land, taking 2 damage if it was a Plains.';
        case 'stepEndMagmaticCoreDamage':
          return 'This enchantment deals X damage divided among targets, where X is its age counters.';
        case 'stepFirstMainTapToTransform':
          return `You may tap ${numberWord(n)} untapped artifacts and/or creatures you control to transform this permanent.`;
        case 'stepFirstMainPayToTransform':
          return `You may pay ${effect.manaCost ? formatManaCost(effect.manaCost) : '{G}'} to transform this permanent.`;
        case 'stepOpponentUpkeepEmptyHandDamage':
          return `If active opponent has ${String(n)} or fewer cards in hand, deal ${String(effect.secondaryAmount ?? 2)} damage to them.`;
        case 'stepOpponentUpkeepExileNextDraw':
          return 'The next time active opponent would draw a card this turn, instead they exile their top card and may play it this turn.';
        case 'stepDrawStepSylvanLibrary':
          return 'You may draw two additional cards, then for each of two cards drawn this turn, pay 4 life or put it on top of your library.';
        case 'stepUpkeepHedronAlignment':
          return 'You may reveal your hand. If you own Hedron Alignment in exile, hand, graveyard, and battlefield, you win the game.';
        case 'stepDelayedExileGy':
          return `At the beginning of the next end step, exile ${numberWord(n)} cards from your graveyard.`;
        case 'stepDelayedReturnCard':
          return "At the beginning of the next end step, return that card to the battlefield under its owner's control.";
        case 'stepDelayedSacrificeTokens':
          return 'At the beginning of the next end step, sacrifice those tokens.';
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [...ALL_36D_TARGETS],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /**
   * 3. CR 700.2 / 608.2d: Generalized modal bullet bodies and "Choose ..."
   * spell, trigger, activated, and Saga chapter resolutions.
   */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto36dModalOrChoiceAction'),
      mode: z.enum([
        // Missing modal bullet modes
        'eachPlayerSacrificesNonartifactCreature',
        'targetPermanentPhasesOut',
        'exileUpToTwiceXGraveyardCards',
        'targetOpponentSacrificesNontokenArtifact',
        'cloakCardFromHand',
        'putCounterOnEachColorlessCreature',
        'exileAnotherCreatureReturnAtEot',
        'eachOpponentSacrificesGreatestPower',
        'exileOpponentsGraveyardsCreateTokens',
        'copyTargetSpell',
        'createTokenCopyOfTarget',
        'returnNonSubtypePermanentFromGy',
        'returnArtifactFromGyOrAnimate',
        'changeLandTypeUntilEot',
        'createDalekToken',
        // Generalized "Choose ..." actions
        'chooseCreaturePumpByColor',
        'chooseDifferentPowerCreaturesPump',
        'chooseOpponentLockAndPlayTop',
        'chooseOpponentLockAndPlayHand',
        'chooseCounterAddOrRemove',
        'chooseCounterAddAnother',
        'chooseOneDestroyAllOthers',
        'chooseCreatureExileNotChosen',
        'chooseOpponentLandDifferenceTokens',
        'chooseOpponentSeparatePilesRing',
        'chooseOpponentDelayedDrawOrTokens',
        'choosePlayerCountersDrawTreasures',
        'chooseTargetMultiKeywordCounters',
        'choosePartyCounters',
        'chooseMv123Reanimate',
        'chooseTokensWithDifferentNamesCopy',
        'chooseRandomKeywordCounter',
        'chooseGyCardColorAddMana',
        'chooseTargetOpponentTeferiProtection',
        'chooseTwoPlayersExchangeCreatures',
        'chooseAnyTargetsRevealMvDamage',
        'chooseTargetBattleDefenseCounter',
        'chooseTargetNonlandGyCastOneSpell',
        'chooseTargetSubtypeGyAttackingSac',
        'chooseUpToFourGyDeliverUntoEvil',
        'chooseNoncreatureSpellExileOrFreeCast',
        'chooseKickedPhaseOutAndDamage',
        'chooseSpellOrPermanentSuspendCopies',
        'chooseNumberCoinFlipDraw',
        'chooseLandTypeLandwalk',
        'chooseOpponentGyEachReturnCreature',
        'chooseTargetEnchantmentCopyUntapScry',
        'chooseExiledNonlandCastAnyColor',
        'chooseSourceCoinFlipDoubleOrPrevent',
        'chooseThreeGyTotalMvReanimate',
        'chooseNameGoadAll',
        'chooseRandomExiledToHand',
        'chooseNonWallAttackOrDestroy',
        'chooseRandomMillAndCascade',
        'chooseBackgroundNote',
      ]),
      amount: z.int().min(0).max(20).optional(),
      power: z.int().min(-10).max(20).optional(),
      toughness: z.int().min(-10).max(20).optional(),
      subtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      subtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).max(3).optional(),
      colors: z.array(ColorSchema).max(5).optional(),
      keywords: z.array(KeywordSchema).max(6).optional(),
      counter: CounterKindSchema.optional(),
      target: TargetSpecSchema.optional(),
    }),
    render: (effect, ctx) => {
      const n = effect.amount ?? 1;
      const p = effect.power ?? 1;
      const t = effect.toughness ?? 1;
      switch (effect.mode) {
        case 'eachPlayerSacrificesNonartifactCreature':
          return 'Each player sacrifices a nonartifact creature of their choice.';
        case 'targetPermanentPhasesOut':
          return `${cap(effect.target ? ctx.who(effect.target) : 'target creature')} phases out.`;
        case 'exileUpToTwiceXGraveyardCards':
          return 'Exile up to twice X target cards from graveyards.';
        case 'targetOpponentSacrificesNontokenArtifact':
          return `${cap(effect.target ? ctx.who(effect.target) : 'target opponent')} sacrifices a nontoken artifact of their choice.`;
        case 'cloakCardFromHand':
          return 'Cloak a card from your hand.';
        case 'putCounterOnEachColorlessCreature':
          return 'Put a +1/+1 counter on each colorless creature you control.';
        case 'exileAnotherCreatureReturnAtEot':
          return `Exile ${effect.target ? ctx.who(effect.target) : 'another target creature you control'}. Return it to the battlefield at the beginning of the next end step.`;
        case 'eachOpponentSacrificesGreatestPower':
          return 'Each opponent sacrifices a creature they control with the greatest power.';
        case 'exileOpponentsGraveyardsCreateTokens':
          return "Exile all opponents' graveyards, then create 0/1 black Thrull creature tokens for each creature card exiled.";
        case 'copyTargetSpell':
          return `Copy ${effect.target ? ctx.who(effect.target) : 'target spell'}.`;
        case 'createTokenCopyOfTarget':
          return `Create a token that's a copy of ${effect.target ? ctx.who(effect.target) : 'target creature'}.`;
        case 'returnNonSubtypePermanentFromGy':
          return `Return target non-${effect.subtype ?? 'Doctor'} permanent card from your graveyard to your hand.`;
        case 'returnArtifactFromGyOrAnimate':
          return 'Return target artifact card from your graveyard to the battlefield; if it is not a creature, it becomes a 3/3 Robot artifact creature with flying.';
        case 'changeLandTypeUntilEot':
          return 'Choose a land type and a basic land type. Each land of the first becomes the second until end of turn.';
        case 'createDalekToken':
          return 'Create a 3/3 black Dalek artifact creature token with menace.';
        case 'chooseCreaturePumpByColor':
          return `Choose ${effect.target ? ctx.who(effect.target) : 'up to one target creature you control'}. Until end of turn, it gets ${formatSigned(p)}/${formatSigned(t)}, gains trample if red, and gains vigilance if white.`;
        case 'chooseDifferentPowerCreaturesPump':
          return 'Choose any number of creatures with different powers. Each gets +X/+X and vigilance until end of turn, where X is this creature’s power.';
        case 'chooseOpponentLockAndPlayTop':
          return `Choose ${effect.target ? ctx.who(effect.target) : 'target opponent'}. Until end of turn, they can't cast spells and you may play the top card of their library using mana of any color.`;
        case 'chooseOpponentLockAndPlayHand':
          return `Choose ${effect.target ? ctx.who(effect.target) : 'target opponent'}. This turn, they can't cast spells or activate abilities and you may play cards from their hand.`;
        case 'chooseCounterAddOrRemove':
          return `Choose a counter on ${effect.target ? ctx.who(effect.target) : 'target permanent'}. Remove it or put another of that kind on it.`;
        case 'chooseCounterAddAnother':
          return `Choose a counter on ${effect.target ? ctx.who(effect.target) : 'target enchantment you control'}. Put another counter of that kind on it.`;
        case 'chooseOneDestroyAllOthers':
          return 'Choose a creature or planeswalker, then destroy all other creatures and planeswalkers.';
        case 'chooseCreatureExileNotChosen':
          return 'Choose a creature you control, each opponent chooses one with equal or lesser power, then exile all unchosen creatures.';
        case 'chooseOpponentLandDifferenceTokens':
          return `Choose ${effect.target ? ctx.who(effect.target) : 'target opponent'}. If they control fewer lands than you, create 4/4 green Troll Warrior tokens with trample equal to the difference.`;
        case 'chooseOpponentSeparatePilesRing':
          return 'Choose an opponent to separate the top four cards of your library into two piles; put one into hand, one into graveyard, and the Ring tempts you.';
        case 'chooseOpponentDelayedDrawOrTokens':
          return "Choose an opponent. At their next end step, draw a card if they didn't attack you, else create three 1/1 Human Soldier tokens.";
        case 'choosePlayerCountersDrawTreasures':
          return 'Choose a player to put two +1/+1 counters on a creature, a second to draw a card, and a third to create two Treasure tokens.';
        case 'chooseTargetMultiKeywordCounters':
          return `Choose ${effect.target ? ctx.who(effect.target) : 'target creature'}. Put ${numberWord(n)} +1/+1 counters and keyword counters on it.`;
        case 'choosePartyCounters':
          return `Choose ${effect.target ? ctx.who(effect.target) : 'target creature you control'}. Put a +1/+1 counter on it for each creature in your party.`;
        case 'chooseMv123Reanimate':
          return 'Choose creature cards with mana values 1, 2, and 3 in your graveyard and return them to the battlefield.';
        case 'chooseTokensWithDifferentNamesCopy':
          return 'Choose any number of artifact and/or creature tokens you control with different names and create a token copy of each.';
        case 'chooseRandomKeywordCounter':
          return 'Choose a kind of counter at random this creature does not have and put one on it.';
        case 'chooseGyCardColorAddMana':
          return 'Choose a color of a card in your graveyard and add one mana of that color.';
        case 'chooseTargetOpponentTeferiProtection':
          return `Choose ${effect.target ? ctx.who(effect.target) : 'target opponent'}. Until their next turn, their life total can't change and their nonland permanents phase out.`;
        case 'chooseTwoPlayersExchangeCreatures':
          return 'Two target players exchange control of equal numbers of creatures they control.';
        case 'chooseAnyTargetsRevealMvDamage':
          return 'For each target player or planeswalker, reveal until a nonland card and deal damage equal to its mana value.';
        case 'chooseTargetBattleDefenseCounter':
          return `Choose ${effect.target ? ctx.who(effect.target) : 'target battle'}. Remove a defense counter if an opponent protects it, else put one on it.`;
        case 'chooseTargetNonlandGyCastOneSpell':
          return `Choose ${effect.target ? ctx.who(effect.target) : 'target nonland permanent card in your graveyard'}. If you haven't cast a spell this turn, you may cast it.`;
        case 'chooseTargetSubtypeGyAttackingSac':
          return `Return a target ${effect.subtype ?? 'Elemental'} creature card with lesser toughness from your graveyard tapped and attacking; sacrifice it at end step.`;
        case 'chooseUpToFourGyDeliverUntoEvil':
          return 'Choose up to four target cards in your graveyard; return all if you control a Bolas planeswalker, else an opponent picks two to leave and return the rest.';
        case 'chooseNoncreatureSpellExileOrFreeCast':
          return `Choose ${effect.target ? ctx.who(effect.target) : 'target noncreature spell an opponent controls'}. They may exile it; otherwise you may cast a noncreature spell from hand for free.`;
        case 'chooseKickedPhaseOutAndDamage':
          return `Choose up to X creatures and/or planeswalkers you control based on times kicked to phase out, then deal ${String(n)} damage to each creature and planeswalker.`;
        case 'chooseSpellOrPermanentSuspendCopies':
          return `Exile ${effect.target ? ctx.who(effect.target) : 'target spell or permanent'} with time counters and create two suspended copies in exile.`;
        case 'chooseNumberCoinFlipDraw':
          return 'Choose a number and flip that many coins until a loss; if you win all, draw two cards per flip.';
        case 'chooseLandTypeLandwalk':
          return 'Choose a land type; this creature gains landwalk of that type until end of turn.';
        case 'chooseOpponentGyEachReturnCreature':
          return "Choose a creature card in an opponent's graveyard and they choose one in yours; you may return both to the battlefield.";
        case 'chooseTargetEnchantmentCopyUntapScry':
          return `Create a nonlegendary token copy of ${effect.target ? ctx.who(effect.target) : 'target enchantment you control'}; if an Aura, untap this and scry 2.`;
        case 'chooseExiledNonlandCastAnyColor':
          return "Exile all opponents' graveyards, choose an exiled nonland card, and you may cast it using mana of any color.";
        case 'chooseSourceCoinFlipDoubleOrPrevent':
          return 'Choose a source you control and flip a coin to double or prevent its next damage this turn.';
        case 'chooseThreeGyTotalMvReanimate':
          return 'Choose up to three target creature cards with total mana value 8 or less in your graveyard and return them as artifacts.';
        case 'chooseNameGoadAll':
          return 'Choose a creature card name, then goad all creatures with that name.';
        case 'chooseRandomExiledToHand':
          return "Choose a card at random exiled with this artifact and put it into its owner's hand.";
        case 'chooseNonWallAttackOrDestroy':
          return "Active player may pay target creature's mana value; otherwise it attacks this turn or is destroyed at end step.";
        case 'chooseRandomMillAndCascade':
          return 'Counter target spell, choose 1, 2, or 3 at random, its controller mills that many and exiles until a differently named nonland card to cast for free.';
        case 'chooseBackgroundNote':
          return 'Choose a Background.';
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [...ALL_36D_TARGETS],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
