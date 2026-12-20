/**
 * Pareto 37C — Pure, universal, CR-faithful effect families unlocking Classic
 * Standard & Modern (2011–2017+) tournament matchup staples:
 *
 * 1. `pareto37cClassicControlAndCombat` — CR 613.1b / 613.4c / 613.6 / 701.21 / 122.1a:
 *    - Compound temporary control-steal with +1/+1 counters, untap, haste,
 *      optional stat/keyword buffs, and delayed end-step sacrifice
 *      (Mark of Mutiny, Claim the Firstborn, filtered Threaten variants).
 *    - Condition-gated & main-phase replacement combat buffs / keyword grants
 *      (Might of Old Krosa, Temur Battle Rage, Ferocious / Delirium / Metalcraft /
 *      Morbid / Threshold / Raid / Landfall combat tricks).
 *    - Group counter sweeps on filtered controlled creatures
 *      (Thalia's Lieutenant and tribal/filtered counter pumps).
 *
 * 2. `pareto37cClassicDamageAndDiscard` — CR 120.3 / 615.12 / 701.8 / 201.2 / 508.1:
 *    - Filtered & unpreventable targeted damage with optional same-name creature
 *      sweep (Izzet Staticaster), non-color recoil land sacrifice (Redcap Melee),
 *      X/fixed damage plus damaged player or planeswalker's controller discard
 *      (Rakdos's Return), and unpreventable color-hate burn (Combust, Fry).
 *    - Direct damage to the player or planeswalker the source is attacking
 *      (Scorch Spitter and attack-target burn triggers).
 *    - Count-scaled damage to each opponent and each planeswalker they control
 *      (Cavalier of Flame and graveyard/board-scaled burn).
 *
 * 3. `pareto37cClassicLandAndManaFlow` — CR 305.2 / 701.17 / 701.19 / 106.1:
 *    - Sacrifice any number of lands (or matching permanents) and search for up
 *      to that many land cards onto the battlefield tapped (Scapeshift).
 *    - Grant N additional land plays this turn (Summer Bloom and multi-land ramp).
 *    - Add N mana in any combination of colors with optional card draw
 *      (Manamorphose and multi-color ritual cantrips).
 *    - Condition-upgraded library search (Traverse the Ulvenwald Delirium tutor
 *      and Threshold/Metalcraft/Ferocious/Morbid conditional tutors).
 *    - Disjunctive sacrifice (e.g. creature or land) plus draw (Dredge).
 *
 * 4. `pareto37cClassicZoneAndCardFlow` — CR 400.7 / 603.7 / 607.2a / 701.10 / 701.18:
 *    - Reveal top card into hand and lose life equal to its mana value, single
 *      or repeatable (Dark Tutelage, Ad Nauseam).
 *    - Scry N, then draw M cards (Omen of the Sea and general ETB/trigger scry+draw).
 *    - Conditional each-player draw (e.g. power 4 or greater) followed by wrath
 *      (Shatter the Sky).
 *    - Scaled gain X life and draw X cards (Nissa, Voice of Zendikar -7,
 *      Hydroid Krasis half-X rounded down).
 *    - Mass graveyard reanimation up to mana value X/N with delayed upkeep or
 *      end-step exile and optional self-exile (Rally the Ancestors).
 *    - Targeted opponent hand-or-graveyard exile with optional life loss
 *      (Agonizing Remorse).
 *    - Shuffle source into owner's library, then scry N (Cavalier of Gales).
 *    - Bounce creature and forbid its owner from casting spells with that name
 *      until your next turn (Reflector Mage).
 *    - Opponent may sacrifice a creature to tap source and put +1/+1 counters
 *      on it (Desecration Demon).
 *    - Lose life unless graveyard condition holds (Mindwrack Demon Delirium).
 *    - Multi-zone battlefield-and/or-graveyard linked exile (Angel of Serenity).
 *    - Library-to-graveyard self-action: return to battlefield or exile to drain
 *      (Narcomoeba, Creeping Chill).
 */
import { z } from 'zod';
import { CardFilterSchema } from '../card-filter';
import { CounterKindSchema } from '../counters';
import { TargetSpecSchema } from '../targets';
import { numberWord } from '../text-util';
import {
  COLOR_WORDS,
  ColorSchema,
  GRANTABLE_KEYWORD_PRINT_NAMES,
  GrantableKeywordSchema,
  SUBTYPE_PATTERN,
} from '../vocabulary';
import { defineEffectKind } from './family';

const noParams = () => [];

const CLASSIC_TARGETS = [
  'noTarget',
  'selfCreature',
  'selfPermanent',
  'anyTarget',
  'targetCreature',
  'targetCreatureYouControl',
  'targetCreatureYouDontControl',
  'targetCreatureOpponentControls',
  'targetPlayer',
  'targetOpponent',
  'targetPlayerOrPlaneswalker',
  'targetPermanent',
  'targetPermanentYouControl',
  'targetPermanentYouDontControl',
  'targetPermanentOpponentControls',
  'targetNonlandPermanentOpponentControls',
  'targetArtifactOrEnchantment',
  'targetCardInYourGraveyard',
  'targetCardInOpponentsGraveyard',
  'targetCardInAGraveyard',
] as const;

const ClassicConditionSchema = z.enum([
  'mainPhaseCast',
  'ferocious',
  'delirium',
  'metalcraft',
  'morbid',
  'threshold',
  'raid',
  'landfall',
]);

const DynamicCountSourceSchema = z.enum([
  'chosenX',
  'halfChosenXRoundDown',
  'landsYouControl',
  'landsInYourGraveyard',
  'creaturesYouControl',
  'artifactsYouControl',
  'cardsInYourGraveyard',
  'instantsSorceriesInGraveyard',
]);

function formatSigned(n: number): string {
  return n < 0 ? String(n) : `+${String(n)}`;
}

function formatKeywordList(keywords: readonly (keyof typeof GRANTABLE_KEYWORD_PRINT_NAMES)[]): string {
  const names = keywords.map((k) => GRANTABLE_KEYWORD_PRINT_NAMES[k]);
  if (names.length <= 1) return names[0] ?? '';
  if (names.length === 2) return `${names[0]!} and ${names[1]!}`;
  return `${names.slice(0, -1).join(', ')}, and ${names[names.length - 1]!}`;
}

function describeConditionClause(cond: z.infer<typeof ClassicConditionSchema>): string {
  switch (cond) {
    case 'mainPhaseCast':
      return 'you cast this spell during your main phase';
    case 'ferocious':
      return 'you control a creature with power 4 or greater';
    case 'delirium':
      return 'there are four or more card types among cards in your graveyard';
    case 'metalcraft':
      return 'you control three or more artifacts';
    case 'morbid':
      return 'a creature died this turn';
    case 'threshold':
      return 'seven or more cards are in your graveyard';
    case 'raid':
      return 'you attacked this turn';
    case 'landfall':
      return 'you had a land enter the battlefield under your control this turn';
  }
}

// ---------------------------------------------------------------------------
// 1. pareto37cClassicControlAndCombat
// ---------------------------------------------------------------------------

const pareto37cClassicControlAndCombat = defineEffectKind({
  schema: z.strictObject({
    kind: z.literal('pareto37cClassicControlAndCombat'),
    mode: z.enum(['gainControlCompound', 'conditionalCombatPump', 'putCountersOnGroup']),
    target: TargetSpecSchema.optional(),
    /** Optional counter kind for group counter sweeps. */
    counter: CounterKindSchema.optional(),
    /** Number of +1/+1 counters to place on stolen creature or group. */
    plusOneCounters: z.int().min(1).max(20).optional(),
    untap: z.literal(true).optional(),
    grantHaste: z.literal(true).optional(),
    sacrificeAtEndStep: z.literal(true).optional(),
    powerDelta: z.int().min(-20).max(20).optional(),
    toughnessDelta: z.int().min(-20).max(20).optional(),
    grantKeywords: z.array(GrantableKeywordSchema).min(1).max(4).optional(),
    condition: ClassicConditionSchema.optional(),
    abilityWord: z.enum(['Ferocious', 'Delirium', 'Metalcraft', 'Morbid', 'Threshold', 'Raid']).optional(),
    /** Replacement stat bonus when `condition` holds (e.g. Might of Old Krosa). */
    altPowerDelta: z.int().min(-20).max(20).optional(),
    altToughnessDelta: z.int().min(-20).max(20).optional(),
    /** Additional stat bonus or keywords when `condition` holds (e.g. Temur Battle Rage). */
    bonusPowerDelta: z.int().min(-20).max(20).optional(),
    bonusToughnessDelta: z.int().min(-20).max(20).optional(),
    bonusKeywords: z.array(GrantableKeywordSchema).min(1).max(4).optional(),
    /** Group scope for `putCountersOnGroup`. */
    groupScope: z
      .enum(['eachOtherSubtypeYouControl', 'eachSubtypeYouControl', 'eachOtherCreatureYouControl'])
      .optional(),
    subtype: z.string().regex(SUBTYPE_PATTERN).optional(),
  }),
  rules: {
    generatableTargets: [],
    handAuthoredTargets: CLASSIC_TARGETS,
    checkParams: noParams,
  },
  listings: { targetCount: true },
  capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  render: (effect) => {
    if (effect.mode === 'gainControlCompound') {
      const parts: string[] = ['Gain control of target creature until end of turn.'];
      if (effect.plusOneCounters !== undefined && effect.untap === true) {
        const cnt = effect.plusOneCounters === 1 ? 'a' : numberWord(effect.plusOneCounters);
        const noun = effect.plusOneCounters === 1 ? '+1/+1 counter' : '+1/+1 counters';
        parts.push(`Put ${cnt} ${noun} on it and untap it.`);
      } else {
        if (effect.plusOneCounters !== undefined) {
          const cnt = effect.plusOneCounters === 1 ? 'a' : numberWord(effect.plusOneCounters);
          const noun = effect.plusOneCounters === 1 ? '+1/+1 counter' : '+1/+1 counters';
          parts.push(`Put ${cnt} ${noun} on that creature.`);
        }
        if (effect.untap === true) parts.push('Untap that creature.');
      }
      if (effect.powerDelta !== undefined || effect.toughnessDelta !== undefined) {
        const p = formatSigned(effect.powerDelta ?? 0);
        const t = formatSigned(effect.toughnessDelta ?? 0);
        if (effect.grantHaste === true) {
          parts.push(`It gets ${p}/${t} and gains haste until end of turn.`);
        } else {
          parts.push(`It gets ${p}/${t} until end of turn.`);
        }
      } else if (effect.grantHaste === true) {
        parts.push('That creature gains haste until end of turn.');
      }
      if (effect.grantKeywords !== undefined && effect.grantKeywords.length > 0) {
        parts.push(`It gains ${formatKeywordList(effect.grantKeywords)} until end of turn.`);
      }
      if (effect.sacrificeAtEndStep === true) {
        parts.push('Sacrifice it at the beginning of the next end step.');
      }
      return parts.join(' ');
    }
    if (effect.mode === 'conditionalCombatPump') {
      const parts: string[] = [];
      const hasBasePt = effect.powerDelta !== undefined || effect.toughnessDelta !== undefined;
      const hasBaseKw = effect.grantKeywords !== undefined && effect.grantKeywords.length > 0;
      if (hasBasePt && hasBaseKw) {
        parts.push(
          `Target creature gets ${formatSigned(effect.powerDelta ?? 0)}/${formatSigned(effect.toughnessDelta ?? 0)} and gains ${formatKeywordList(effect.grantKeywords!)} until end of turn.`,
        );
      } else if (hasBasePt) {
        parts.push(
          `Target creature gets ${formatSigned(effect.powerDelta ?? 0)}/${formatSigned(effect.toughnessDelta ?? 0)} until end of turn.`,
        );
      } else if (hasBaseKw) {
        parts.push(`Target creature gains ${formatKeywordList(effect.grantKeywords!)} until end of turn.`);
      }
      if (effect.condition !== undefined) {
        const condText = describeConditionClause(effect.condition);
        const prefix = effect.abilityWord !== undefined ? `${effect.abilityWord} — ` : '';
        if (effect.altPowerDelta !== undefined || effect.altToughnessDelta !== undefined) {
          parts.push(
            `${prefix}If ${condText}, that creature gets ${formatSigned(effect.altPowerDelta ?? 0)}/${formatSigned(effect.altToughnessDelta ?? 0)} until end of turn instead.`,
          );
        } else if (effect.bonusKeywords !== undefined && effect.bonusKeywords.length > 0) {
          parts.push(
            `${prefix}That creature also gains ${formatKeywordList(effect.bonusKeywords)} until end of turn if ${condText}.`,
          );
        } else if (effect.bonusPowerDelta !== undefined || effect.bonusToughnessDelta !== undefined) {
          parts.push(
            `${prefix}If ${condText}, that creature also gets ${formatSigned(effect.bonusPowerDelta ?? 0)}/${formatSigned(effect.bonusToughnessDelta ?? 0)} until end of turn.`,
          );
        }
      }
      return parts.join(' ');
    }
    // putCountersOnGroup
    const count = effect.plusOneCounters ?? 1;
    const cntWord = count === 1 ? 'a' : numberWord(count);
    const counterNoun = count === 1 ? '+1/+1 counter' : '+1/+1 counters';
    const sub = effect.subtype ?? 'creature';
    const scopeText =
      effect.groupScope === 'eachOtherSubtypeYouControl'
        ? `each other ${sub} you control`
        : effect.groupScope === 'eachSubtypeYouControl'
          ? `each ${sub} you control`
          : 'each other creature you control';
    return `Put ${cntWord} ${counterNoun} on ${scopeText}.`;
  },
});

// ---------------------------------------------------------------------------
// 2. pareto37cClassicDamageAndDiscard
// ---------------------------------------------------------------------------

const pareto37cClassicDamageAndDiscard = defineEffectKind({
  schema: z.strictObject({
    kind: z.literal('pareto37cClassicDamageAndDiscard'),
    mode: z.enum([
      'filteredUnpreventableDamage',
      'attackedTargetDamage',
      'eachOpponentAndPlaneswalkerDamage',
      'eachOpponentDrain',
    ]),
    target: TargetSpecSchema.optional(),
    amount: z.int().min(1).max(30).optional(),
    useX: z.literal(true).optional(),
    countBy: DynamicCountSourceSchema.optional(),
    unpreventable: z.literal(true).optional(),
    opponentOnly: z.literal(true).optional(),
    alsoDamageSameName: z.literal(true).optional(),
    ifNonColorSacrificeLand: ColorSchema.optional(),
    targetControllerDiscards: z.union([z.literal('sameAsDamage'), z.int().min(1).max(10)]).optional(),
    exileIfDiesThisTurn: z.literal(true).optional(),
  }),
  rules: {
    generatableTargets: [],
    handAuthoredTargets: CLASSIC_TARGETS,
    checkParams: noParams,
  },
  listings: { targetCount: true },
  capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  render: (effect) => {
    const amtText = effect.useX === true || effect.countBy !== undefined ? 'X' : String(effect.amount ?? 1);
    if (effect.mode === 'attackedTargetDamage') {
      return `This creature deals ${amtText} damage to the player or planeswalker it's attacking.`;
    }
    if (effect.mode === 'eachOpponentAndPlaneswalkerDamage') {
      const suffix =
        effect.countBy === 'landsInYourGraveyard'
          ? ', where X is the number of land cards in your graveyard'
          : effect.countBy === 'artifactsYouControl'
            ? ', where X is the number of artifacts you control'
            : effect.countBy === 'cardsInYourGraveyard'
              ? ', where X is the number of cards in your graveyard'
              : effect.countBy === 'instantsSorceriesInGraveyard'
                ? ', where X is the number of instant and sorcery cards in your graveyard'
                : '';
      return `It deals ${amtText} damage to each opponent and each planeswalker they control${suffix}.`;
    }
    if (effect.mode === 'eachOpponentDrain') {
      return `Deals ${amtText} damage to each opponent and you gain ${amtText} life.`;
    }
    // filteredUnpreventableDamage
    const parts: string[] = [];
    if (effect.alsoDamageSameName === true) {
      parts.push(
        `This creature deals ${amtText} damage to target creature and each other creature with the same name as that creature.`,
      );
    } else if (effect.target?.kind === 'targetPlayerOrPlaneswalker') {
      parts.push(
        `Deals ${amtText} damage to target ${effect.opponentOnly === true ? 'opponent' : 'player'} or planeswalker.`,
      );
    } else if (effect.target?.kind === 'targetPermanent') {
      parts.push(`Deals ${amtText} damage to target creature or planeswalker.`);
    } else {
      parts.push(`Deals ${amtText} damage to target creature.`);
    }
    if (effect.unpreventable === true) {
      parts.push("The damage can't be prevented.");
    }
    if (effect.ifNonColorSacrificeLand !== undefined) {
      parts.push(
        `If a non${COLOR_WORDS[effect.ifNonColorSacrificeLand]} permanent is dealt damage this way, you sacrifice a land.`,
      );
    }
    if (effect.targetControllerDiscards !== undefined) {
      const discText =
        effect.targetControllerDiscards === 'sameAsDamage'
          ? `${amtText} cards`
          : effect.targetControllerDiscards === 1
            ? 'a card'
            : `${numberWord(effect.targetControllerDiscards)} cards`;
      parts.push(`That player or that planeswalker's controller discards ${discText}.`);
    }
    if (effect.exileIfDiesThisTurn === true) {
      parts.push('If a permanent dealt damage this way would die this turn, exile it instead.');
    }
    return parts.join(' ');
  },
});

// ---------------------------------------------------------------------------
// 3. pareto37cClassicLandAndManaFlow
// ---------------------------------------------------------------------------

const pareto37cClassicLandAndManaFlow = defineEffectKind({
  schema: z.strictObject({
    kind: z.literal('pareto37cClassicLandAndManaFlow'),
    mode: z.enum([
      'sacrificeAnyNumberSearchLands',
      'extraLandPlaysThisTurn',
      'addAnyCombinationMana',
      'conditionalSearchLibrary',
      'sacrificeDisjunctiveAndDraw',
    ]),
    target: TargetSpecSchema.optional(),
    count: z.int().min(1).max(10).optional(),
    drawCount: z.int().min(1).max(10).optional(),
    tapped: z.literal(true).optional(),
    colors: z.array(ColorSchema).min(1).max(5).optional(),
    condition: ClassicConditionSchema.optional(),
    abilityWord: z.enum(['Delirium', 'Threshold', 'Metalcraft', 'Ferocious', 'Morbid']).optional(),
    baseFilter: CardFilterSchema.optional(),
    enhancedFilter: CardFilterSchema.optional(),
    searchDestination: z.enum(['hand', 'battlefield', 'battlefieldTapped']).optional(),
    sacrificeCardTypes: z
      .array(z.enum(['creature', 'land', 'artifact', 'enchantment', 'planeswalker']))
      .min(2)
      .max(3)
      .optional(),
  }),
  rules: {
    generatableTargets: [],
    handAuthoredTargets: CLASSIC_TARGETS,
    checkParams: noParams,
  },
  listings: { targetCount: true },
  capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  render: (effect) => {
    switch (effect.mode) {
      case 'sacrificeAnyNumberSearchLands':
        return `Sacrifice any number of lands. Search your library for up to that many land cards, put them onto the battlefield${effect.tapped === true ? ' tapped' : ''}, then shuffle.`;
      case 'extraLandPlaysThisTurn': {
        const n = effect.count ?? 1;
        return n === 1
          ? 'You may play an additional land this turn.'
          : `You may play up to ${numberWord(n)} additional lands this turn.`;
      }
      case 'addAnyCombinationMana': {
        const n = effect.count ?? 2;
        const manaLine = `Add ${numberWord(n)} mana in any combination of colors.`;
        if (effect.drawCount === undefined) return manaLine;
        const drawLine =
          effect.drawCount === 1 ? 'Draw a card.' : `Draw ${numberWord(effect.drawCount)} cards.`;
        return `${manaLine} ${drawLine}`;
      }
      case 'conditionalSearchLibrary': {
        const cond = effect.condition ?? 'delirium';
        const prefix = effect.abilityWord !== undefined ? `${effect.abilityWord} — ` : '';
        return `Search your library for a basic land card, reveal it, put it into your hand, then shuffle. ${prefix}If ${describeConditionClause(cond)}, instead search your library for a creature or land card, reveal it, put it into your hand, then shuffle.`;
      }
      case 'sacrificeDisjunctiveAndDraw': {
        const types = (effect.sacrificeCardTypes ?? ['creature', 'land']).join(' or ');
        const draw =
          (effect.drawCount ?? 1) === 1 ? 'Draw a card.' : `Draw ${numberWord(effect.drawCount ?? 1)} cards.`;
        return `Sacrifice a ${types}. ${draw}`;
      }
    }
  },
});

// ---------------------------------------------------------------------------
// 4. pareto37cClassicZoneAndCardFlow
// ---------------------------------------------------------------------------

const pareto37cClassicZoneAndCardFlow = defineEffectKind({
  schema: z.strictObject({
    kind: z.literal('pareto37cClassicZoneAndCardFlow'),
    mode: z.enum([
      'revealTopToHandLoseMvLife',
      'scryThenDraw',
      'conditionalEachPlayerDrawThenDestroyAll',
      'scaledGainLifeAndDraw',
      'reanimateGraveyardMaxMvAndDelayedExile',
      'exileFromHandOrGraveyard',
      'shuffleSelfAndScry',
      'bounceAndForbidCastUntilNextTurn',
      'opponentMaySacrificeToTapAndPumpSelf',
      'deliriumUpkeepLoseLife',
      'exileMultiZoneLinked',
      'selfLibraryMillAction',
      'defendingPlayerExilesTop',
    ]),
    target: TargetSpecSchema.optional(),
    count: z.int().min(1).max(20).optional(),
    drawCount: z.int().min(1).max(10).optional(),
    scryCount: z.int().min(1).max(10).optional(),
    amount: z.int().min(1).max(20).optional(),
    repeatable: z.literal(true).optional(),
    minPower: z.int().min(1).max(20).optional(),
    scaleBy: DynamicCountSourceSchema.optional(),
    useX: z.literal(true).optional(),
    maxManaValue: z.int().min(0).max(20).optional(),
    delayedExileStep: z.enum(['nextUpkeep', 'nextEndStep']).optional(),
    exileSourceSpell: z.literal(true).optional(),
    loseLife: z.int().min(1).max(10).optional(),
    plusOneCounters: z.int().min(1).max(10).optional(),
    millOutcome: z.enum(['putOntoBattlefield', 'exileDrainOpponents']).optional(),
    optional: z.literal(true).optional(),
  }),
  rules: {
    generatableTargets: [],
    handAuthoredTargets: CLASSIC_TARGETS,
    checkParams: noParams,
  },
  listings: { targetCount: true },
  capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  render: (effect) => {
    switch (effect.mode) {
      case 'revealTopToHandLoseMvLife':
        return effect.repeatable === true
          ? 'Reveal the top card of your library and put that card into your hand. You lose life equal to its mana value. You may repeat this process any number of times.'
          : 'Reveal the top card of your library and put that card into your hand. You lose life equal to its mana value.';
      case 'scryThenDraw': {
        const s = effect.scryCount ?? 1;
        const d = effect.drawCount ?? 1;
        return `Scry ${String(s)}, then ${d === 1 ? 'draw a card' : `draw ${numberWord(d)} cards`}.`;
      }
      case 'conditionalEachPlayerDrawThenDestroyAll': {
        const p = effect.minPower ?? 4;
        return `Each player who controls a creature with power ${String(p)} or greater draws a card. Then destroy all creatures.`;
      }
      case 'scaledGainLifeAndDraw': {
        if (effect.scaleBy === 'halfChosenXRoundDown') {
          return 'You gain half X life and draw half X cards. Round down each time.';
        }
        const byText =
          effect.scaleBy === 'landsYouControl'
            ? 'the number of lands you control'
            : effect.scaleBy === 'creaturesYouControl'
              ? 'the number of creatures you control'
              : 'the number of cards in your graveyard';
        return `You gain X life and draw X cards, where X is ${byText}.`;
      }
      case 'reanimateGraveyardMaxMvAndDelayedExile': {
        const mvText = effect.useX === true ? 'X' : String(effect.maxManaValue ?? 3);
        const stepText = effect.delayedExileStep === 'nextEndStep' ? 'next end step' : 'next upkeep';
        const selfExile = effect.exileSourceSpell === true ? ' Exile this spell.' : '';
        return `Return each creature card with mana value ${mvText} or less from your graveyard to the battlefield. Exile those creatures at the beginning of your ${stepText}.${selfExile}`;
      }
      case 'exileFromHandOrGraveyard': {
        const lifeSuffix = effect.loseLife !== undefined ? ` You lose ${String(effect.loseLife)} life.` : '';
        return `Target opponent reveals their hand. You choose a nonland card from it or a card from their graveyard. Exile that card.${lifeSuffix}`;
      }
      case 'shuffleSelfAndScry':
        return `Shuffle it into its owner's library, then scry ${String(effect.scryCount ?? 2)}.`;
      case 'bounceAndForbidCastUntilNextTurn':
        return "Return target creature an opponent controls to its owner's hand. That creature's owner can't cast spells with the same name as that creature until your next turn.";
      case 'opponentMaySacrificeToTapAndPumpSelf': {
        const c = effect.plusOneCounters ?? 1;
        const cnt = c === 1 ? 'a +1/+1 counter' : `${numberWord(c)} +1/+1 counters`;
        return `Any opponent may sacrifice a creature of their choice. If a player does, tap this creature and put ${cnt} on it.`;
      }
      case 'deliriumUpkeepLoseLife':
        return `Delirium — You lose ${String(effect.amount ?? 4)} life unless there are four or more card types among cards in your graveyard.`;
      case 'exileMultiZoneLinked': {
        const n = effect.count ?? 3;
        return `You may exile up to ${numberWord(n)} other target creatures from the battlefield and/or creature cards from graveyards.`;
      }
      case 'selfLibraryMillAction': {
        if (effect.millOutcome === 'exileDrainOpponents') {
          const amt = effect.amount ?? 3;
          return `You may exile this card. If you do, it deals ${String(amt)} damage to each opponent and you gain ${String(amt)} life.`;
        }
        return 'You may put this card onto the battlefield.';
      }
      case 'defendingPlayerExilesTop': {
        const n = effect.count ?? 1;
        return `Defending player exiles the top ${n === 1 ? 'card' : `${numberWord(n)} cards`} of their library.`;
      }
    }
  },
});

export const pareto37cClassicMatchupsFamily = [
  pareto37cClassicControlAndCombat,
  pareto37cClassicDamageAndDiscard,
  pareto37cClassicLandAndManaFlow,
  pareto37cClassicZoneAndCardFlow,
] as const;
