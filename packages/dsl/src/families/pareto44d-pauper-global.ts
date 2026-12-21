/**
 * Pareto 44D — CR-faithful parameterized DSL effect families closing top
 * blockers in The Pauper Cube (`pauper-cube-v1.json`) and high-yield disjoint
 * global Scryfall Paper 30k `trigger.event`, `token.create`, and
 * `ability.activated` clusters:
 *
 * 1. `pareto44dPauperSpellAction`: Pauper Cube & global spell/ETB actions
 *    (Planeshift color-gating bounces, mill-and-return-to-hand, death-return
 *    grants like Undying Malice / Feign Death, dual-keyword grants, tribal
 *    keyword grants, noncolor damage, X-graveyard return, draw-then-scry,
 *    Thraben Charm, Focus Fire, Monstrous Emergence, Ashes to Ashes, Pulse of
 *    Murasa, Diregraf Horde, and token-creating spell payoffs).
 * 2. `pareto44dTriggerEventAction`: Opus spell-cast triggers, block/becomes-
 *    blocked triggers (Gustcloak, Clockwork, Robber Fly, Serene Master,
 *    Anzrag, etc.), Landfall triggers (Emeria Shepherd, Guardian of Tazeem,
 *    Oran-Rief Hydra, Phylath, Chani, Strider, etc.), death/leaves/sacrifice/
 *    lifegain/draw triggers (Iron Apprentice, Guildsworn Prowler, Miner's
 *    Guidewing, Kresh, Drizzt, Garna, Trelasarra, Heliod, Ominous Seas,
 *    Toothy, Carnophage, Archfiend of the Dross, etc.).
 * 3. `pareto44dActivatedAbilityAction`: Crypt Rats, Fireslinger, Sparksmith,
 *    Bogardan Dragonheart, Bonder's Ornament, Mirrorshell Crab, oil-counter
 *    and counter-removal activations, sacrifice-scaled activations (Bushmeat
 *    Poacher, Altar of Dementia, Greater Good, Eye of Yawgmoth, Vish Kal,
 *    Dina, Ravenous Amulet, etc.), discard-cost activations (Trained
 *    Pronghorn, Cephalid Inkshrouder, Grotesque Hybrid, Sophic Centaur,
 *    Chromium, Chainer, etc.), and token-creating activations.
 */
import { z } from 'zod';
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

const PARETO44D_HAND_TARGETS = [
  'noTarget',
  'anyTarget',
  'targetCreature',
  'targetCreatureYouControl',
  'targetCreatureYouDontControl',
  'targetCreatureOpponentControls',
  'targetCreatureDefendingPlayerControls',
  'targetPermanent',
  'targetPermanentYouControl',
  'targetPermanentOpponentControls',
  'targetNonlandPermanentOpponentControls',
  'targetArtifactOrEnchantment',
  'targetArtifactYouControl',
  'targetPlayer',
  'targetOpponent',
  'targetCardInYourGraveyard',
  'targetCardInAGraveyard',
  'targetCardInOpponentsGraveyard',
] as const;

const SourceNounSchema = z.enum([
  'creature',
  'artifact',
  'enchantment',
  'permanent',
  'vehicle',
  'cardName',
  'shortName',
]);

type SourceNoun44d = z.infer<typeof SourceNounSchema>;

const SubtypeTextSchema = z.string().regex(SUBTYPE_PATTERN);
const CounterTextSchema = z.string().regex(/^[a-z0-9+-][a-z0-9 +1/-]{0,24}$/u);
const ManaTextSchema = z.string().regex(/^(?:\{(?:[0-9]+|X|[WUBRGC]|[WUBRG]\/[WUBRG])\})+$/u);

function sourceLabel(noun: SourceNoun44d | undefined, cardName: string): string {
  if (noun === 'cardName') return cardName;
  if (noun === 'shortName') {
    const comma = cardName.indexOf(',');
    if (comma > 0) return cardName.slice(0, comma);
    const theIdx = cardName.indexOf(' the ');
    if (theIdx > 0) return cardName.slice(0, theIdx);
    return cardName;
  }
  if (noun === 'artifact') return 'this artifact';
  if (noun === 'enchantment') return 'this enchantment';
  if (noun === 'permanent') return 'this permanent';
  if (noun === 'vehicle') return 'this Vehicle';
  return 'this creature';
}

function pluralSubtype(subtype: string): string {
  if (subtype === 'Elf') return 'Elves';
  if (subtype === 'Wolf') return 'Wolves';
  if (subtype === 'Werewolf') return 'Werewolves';
  if (subtype === 'Treefolk' || subtype === 'Merfolk' || subtype === 'Eldrazi') return subtype;
  if (subtype === 'Fungus') return 'Fungi';
  if (subtype === 'Mouse') return 'Mice';
  if (subtype === 'Ally') return 'Allies';
  if (subtype === 'Mercenary') return 'Mercenaries';
  if (subtype === 'Faerie') return 'Faeries';
  if (subtype.endsWith('s') || subtype.endsWith('x') || subtype.endsWith('ch') || subtype.endsWith('sh')) {
    return `${subtype}es`;
  }
  return `${subtype}s`;
}

function formatSigned(n: number): string {
  return n < 0 ? String(n) : `+${String(n)}`;
}

function kwName(kw: z.infer<typeof GrantableKeywordSchema>): string {
  return GRANTABLE_KEYWORD_PRINT_NAMES[kw];
}

function withArt(word: string): string {
  return /^[aeiou]/iu.test(word) ? `an ${word}` : `a ${word}`;
}

export const pareto44dPauperGlobalFamily = [
  // =========================================================================
  // 1. SPELL, ETB, AND KEYWORD-GRANT ACTIONS
  // =========================================================================
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto44dPauperSpellAction'),
      mode: z.enum([
        'gatingBounceColorCreature',
        'millAndReturnCardToHand',
        'grantDiesReturnUntilEot',
        'grantTwoKeywordsUntilEot',
        'subtypeGainKeywordsUntilEot',
        'dealDamageToNonColorCreature',
        'returnXTargetCardsFromGraveyard',
        'exileTwoNonartifactCreaturesDamageSelf',
        'returnGraveyardCreatureOrLandGainLife',
        'drawThenScry',
        'drawThenPutHandOnBottom',
        'returnUpToOneOtherPermIfDoCounter',
        'thrabenCharmTwiceCreaturesDamage',
        'exileAnyNumberGraveyards',
        'focusFireDamage',
        'monstrousEmergenceDamage',
        'exileGraveyardInstantOrSorceryCastNextEnd',
        'etbExileAnotherCreatureLinked',
        'ltbReturnLinkedExiled',
        'etbCreateDecayedZombiesAndExileGraveyards',
        'etbIfOpponentLostLifeAddMana',
        'pulseOfTheTangleReturnCheck',
        'goldRushPumpPerTreasure',
        'matchTheOddsCountersPerOpponentCreature',
        'galadhrimAmbushPreventNonElfCombatDamage',
        'experimentalOverloadTokenAndReturn',
        'rallyForTheThroneAdamantLife',
        'dinOfTheFireherdSacPerColor',
        'swarmyardMassacreWeakenNonTribe',
        'invokeTheAncientsKeywordCounters',
        'targetPlayerPutsHandCardOnTop',
        'unbreakableFormationAddendum',
        'splittingPowerstoneLegendaryDraw',
        'createEldraziSpawnTokens',
        'scarbladeMaliceDeathToken',
        'justALilGuySetOneOne',
        'returnSelfFromGraveyardOnDies',
      ]),
      target: TargetSpecSchema,
      sourceNoun: SourceNounSchema.optional(),
      color1: ColorSchema.optional(),
      color2: ColorSchema.optional(),
      amount: z.int().min(0).max(30).optional(),
      secondAmount: z.int().min(0).max(30).optional(),
      powerDelta: z.int().min(-20).max(20).optional(),
      toughnessDelta: z.int().min(-20).max(20).optional(),
      keyword: GrantableKeywordSchema.optional(),
      secondKeyword: GrantableKeywordSchema.optional(),
      thirdKeyword: GrantableKeywordSchema.optional(),
      subtype: SubtypeTextSchema.optional(),
      secondSubtype: SubtypeTextSchema.optional(),
      cardFilter: z
        .enum(['permanent', 'creature', 'land', 'creatureOrLand', 'instantOrSorcery', 'artifactOrCreature'])
        .optional(),
      fromPhrase: z.enum(['graveyard', 'amongThem', 'milledCards', 'cardsMilledThisWay']).optional(),
      verb: z.enum(['return', 'put']).optional(),
      conjunction: z.enum(['then', 'period']).optional(),
      tapped: z.boolean().optional(),
      withPlusOneCounter: z.boolean().optional(),
      suspect: z.boolean().optional(),
      controlledOnly: z.boolean().optional(),
      counterIfNot: z.boolean().optional(),
      firstSpellOnly: z.boolean().optional(),
      squirrelFood: z.boolean().optional(),
      manaCode: ManaTextSchema.optional(),
      countFrom: z.literal('chosenX').optional(),
    }),
    render: (effect, ctx) => {
      const self = sourceLabel(effect.sourceNoun, ctx.cardName);
      switch (effect.mode) {
        case 'gatingBounceColorCreature': {
          const c1 = COLOR_WORDS[effect.color1 ?? 'U'];
          const c2 = COLOR_WORDS[effect.color2 ?? 'B'];
          return `Return a ${c1} or ${c2} creature you control to its owner's hand.`;
        }
        case 'millAndReturnCardToHand': {
          const n = effect.amount ?? 3;
          const nWord = numberWord(n);
          const filterText =
            effect.cardFilter === 'creature'
              ? 'creature'
              : effect.cardFilter === 'land'
                ? 'land'
                : effect.cardFilter === 'creatureOrLand'
                  ? 'creature or land'
                  : 'permanent';
          const fromText =
            effect.fromPhrase === 'graveyard'
              ? 'from your graveyard'
              : effect.fromPhrase === 'milledCards'
                ? 'from among the milled cards'
                : effect.fromPhrase === 'cardsMilledThisWay'
                  ? 'from among the cards milled this way'
                  : 'from among them';
          const verb = effect.verb ?? 'put';
          const dest = verb === 'return' ? 'to your hand' : 'into your hand';
          const lead =
            effect.conjunction === 'then'
              ? `Mill ${nWord} cards, then you may ${verb} a ${filterText} card ${fromText} ${dest}.`
              : `Mill ${nWord} cards. You may ${verb} a ${filterText} card ${fromText} ${dest}.`;
          const extras: string[] = [];
          if (effect.counterIfNot === true) {
            extras.push(`If you don't, put a +1/+1 counter on ${self}.`);
          }
          if (effect.squirrelFood === true) {
            extras.push(
              'If you control a Squirrel or returned a Squirrel card to your hand this way, create a Food token.',
            );
          }
          if (effect.secondAmount !== undefined && effect.secondAmount > 0) {
            extras.push(
              effect.firstSpellOnly === true
                ? `If this spell is the first spell you've cast this game, you gain ${effect.secondAmount} life.`
                : `You gain ${effect.secondAmount} life.`,
            );
          }
          return [lead, ...extras].join(' ');
        }
        case 'grantDiesReturnUntilEot': {
          const subj =
            effect.target.kind === 'targetCreatureYouControl'
              ? effect.target.excludeSource === true
                ? 'another target creature you control'
                : 'target creature you control'
              : 'target creature';
          const ptPart =
            effect.powerDelta !== undefined || effect.toughnessDelta !== undefined
              ? `gets ${formatSigned(effect.powerDelta ?? 0)}/${formatSigned(effect.toughnessDelta ?? 0)} and `
              : '';
          const kwPart = effect.keyword !== undefined ? `${kwName(effect.keyword)} and ` : '';
          const tappedPart = effect.tapped === true ? ' tapped' : '';
          const counterPart = effect.withPlusOneCounter === true ? ' with a +1/+1 counter on it' : '';
          const suspectPart = effect.suspect === true ? ' and suspect it' : '';
          return `Until end of turn, ${subj} ${ptPart}gains ${kwPart}"When this creature dies, return it to the battlefield${tappedPart} under its owner's control${counterPart}${suspectPart}."`;
        }
        case 'grantTwoKeywordsUntilEot': {
          const subj =
            effect.controlledOnly === true || effect.target.kind === 'targetCreatureYouControl'
              ? 'Target creature you control'
              : 'Target creature';
          const k1 = kwName(effect.keyword ?? 'deathtouch');
          const k2 = kwName(effect.secondKeyword ?? 'lifelink');
          return `${subj} gains ${k1} and ${k2} until end of turn.`;
        }
        case 'subtypeGainKeywordsUntilEot': {
          const s1 = pluralSubtype(effect.subtype ?? 'Human');
          const subj =
            effect.secondSubtype !== undefined ? `${s1} and ${pluralSubtype(effect.secondSubtype)}` : s1;
          const kws = [effect.keyword ?? 'haste'];
          if (effect.secondKeyword !== undefined) kws.push(effect.secondKeyword);
          if (effect.thirdKeyword !== undefined) kws.push(effect.thirdKeyword);
          const kwText =
            kws.length === 1
              ? kwName(kws[0]!)
              : kws.length === 2
                ? `${kwName(kws[0]!)} and ${kwName(kws[1]!)}`
                : `${kwName(kws[0]!)}, ${kwName(kws[1]!)}, and ${kwName(kws[2]!)}`;
          return `${subj} you control gain ${kwText} until end of turn.`;
        }
        case 'dealDamageToNonColorCreature': {
          const dmg = effect.amount ?? 3;
          const col = COLOR_WORDS[effect.color1 ?? 'W'];
          return `${ctx.cardName} deals ${dmg} damage to target non${col} creature.`;
        }
        case 'returnXTargetCardsFromGraveyard': {
          const filter = effect.cardFilter === 'creature' ? 'creature' : 'permanent';
          return `Return X target ${filter} cards from your graveyard to your hand.`;
        }
        case 'exileTwoNonartifactCreaturesDamageSelf': {
          const dmg = effect.amount ?? 5;
          return `Exile two target nonartifact creatures. ${ctx.cardName} deals ${dmg} damage to you.`;
        }
        case 'returnGraveyardCreatureOrLandGainLife': {
          const life = effect.amount ?? 6;
          return `Return target creature or land card from a graveyard to its owner's hand. You gain ${life} life.`;
        }
        case 'drawThenScry': {
          const d = effect.amount ?? 1;
          const s = effect.secondAmount ?? 2;
          return `Draw ${d === 1 ? 'a card' : `${numberWord(d)} cards`}, then scry ${s}.`;
        }
        case 'drawThenPutHandOnBottom': {
          const d = effect.amount ?? 2;
          const b = effect.secondAmount ?? 2;
          return `Draw ${numberWord(d)} cards, then put ${numberWord(b)} cards from your hand on the bottom of your library.`;
        }
        case 'returnUpToOneOtherPermIfDoCounter':
          return `Return up to one other target permanent you control to its owner's hand. If you do, put a +1/+1 counter on ${self}.`;
        case 'thrabenCharmTwiceCreaturesDamage':
          return `${ctx.cardName} deals damage equal to twice the number of creatures you control to target creature.`;
        case 'exileAnyNumberGraveyards':
          return "Exile any number of target players' graveyards.";
        case 'focusFireDamage': {
          const base = effect.amount ?? 2;
          return `${ctx.cardName} deals X damage to target attacking or blocking creature, where X is ${base} plus the number of creatures and/or Spacecraft you control.`;
        }
        case 'monstrousEmergenceDamage':
          return `${ctx.cardName} deals damage equal to the power of the creature you chose or the card you revealed to target creature.`;
        case 'exileGraveyardInstantOrSorceryCastNextEnd':
          return 'Exile up to one target instant or sorcery card from your graveyard. You may cast that card until the end of your next turn.';
        case 'etbExileAnotherCreatureLinked':
          return effect.controlledOnly === true
            ? 'Exile up to one other target creature you control until this creature leaves the battlefield.'
            : 'Exile another target creature.';
        case 'ltbReturnLinkedExiled':
          return "Return the exiled card to the battlefield under its owner's control.";
        case 'etbCreateDecayedZombiesAndExileGraveyards': {
          const n = effect.amount ?? 2;
          const ex = effect.secondAmount ?? 2;
          return `Create ${numberWord(n)} 2/2 black Zombie creature tokens with decayed. When you do, exile up to ${numberWord(ex)} target cards from graveyards.`;
        }
        case 'etbIfOpponentLostLifeAddMana':
          return `If an opponent lost life this turn, add ${effect.manaCode ?? '{R}{R}{R}'}.`;
        case 'pulseOfTheTangleReturnCheck':
          return `Then if an opponent controls more creatures than you, return ${ctx.cardName} to its owner's hand.`;
        case 'goldRushPumpPerTreasure':
          return 'Until end of turn, up to one target creature gets +2/+2 for each Treasure you control.';
        case 'matchTheOddsCountersPerOpponentCreature':
          return 'Create a 1/1 white Ally creature token. Put a +1/+1 counter on it for each creature your opponents control.';
        case 'galadhrimAmbushPreventNonElfCombatDamage':
          return 'Create X 1/1 green Elf Warrior creature tokens, where X is the number of attacking creatures. Prevent all combat damage that would be dealt this turn by non-Elf creatures.';
        case 'experimentalOverloadTokenAndReturn':
          return `Create an X/X blue and red Weird creature token, where X is the number of instant and sorcery cards in your graveyard. Then you may return an instant or sorcery card from your graveyard to your hand. Exile ${ctx.cardName}.`;
        case 'rallyForTheThroneAdamantLife':
          return 'If at least three white mana was spent to cast this spell, you gain 1 life for each creature you control.';
        case 'dinOfTheFireherdSacPerColor':
          return 'Target opponent sacrifices a creature of their choice for each black creature you control, then sacrifices a land of their choice for each red creature you control.';
        case 'swarmyardMassacreWeakenNonTribe':
          return "Then each creature that isn't an Insect, Rat, Spider, or Squirrel gets -1/-1 until end of turn for each creature you control that's an Insect, Rat, Spider, or Squirrel.";
        case 'invokeTheAncientsKeywordCounters':
          return 'Create two 4/5 green Spirit creature tokens. For each of them, put your choice of a reach counter, a vigilance counter, or a trample counter on it.';
        case 'targetPlayerPutsHandCardOnTop':
          return 'Target player puts a card from their hand on top of their library.';
        case 'unbreakableFormationAddendum':
          return 'If you cast this spell during your main phase, put a +1/+1 counter on each of those creatures and they gain vigilance until end of turn.';
        case 'splittingPowerstoneLegendaryDraw':
          return 'Create two tapped Powerstone tokens. If the sacrificed artifact was legendary, draw a card.';
        case 'createEldraziSpawnTokens': {
          const n = effect.amount ?? 2;
          return `Create ${n === 1 ? 'a' : numberWord(n)} 0/1 colorless Eldrazi Spawn creature ${n === 1 ? 'token' : 'tokens'} with "Sacrifice this token: Add {C}."`;
        }
        case 'scarbladeMaliceDeathToken':
          return 'When that creature dies this turn, create a 2/2 black and green Elf creature token.';
        case 'justALilGuySetOneOne':
          return "That creature is 1/1 until end of turn and can't be anything other than 1/1 until end of turn.";
        case 'returnSelfFromGraveyardOnDies': {
          const tappedPart = effect.tapped === true ? ' tapped' : '';
          const counterPart = effect.withPlusOneCounter === true ? ' with a +1/+1 counter on it' : '';
          return `Return this card to the battlefield${tappedPart} under its owner's control${counterPart}.`;
        }
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: PARETO44D_HAND_TARGETS,
      checkParams: noParams,
    },
    listings: { targetCount: true, anyNumberTarget: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // =========================================================================
  // 2. TRIGGER.EVENT RESPONSES (OPUS, COMBAT/BLOCK, LANDFALL, DIES/LIFE/DRAW)
  // =========================================================================
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto44dTriggerEventAction'),
      mode: z.enum([
        // Opus (9 cards)
        'opusPump',
        'opusCounters',
        'opusLoot',
        'opusBurnEachOpponent',
        'opusCounterAndRedMana',
        'opusPumpOrCounters',
        'opusPumpAndImpulse',
        'opusMill',
        'opusPumpAndDoubleStrike',
        // Blocks / Becomes blocked / Attacks or blocks
        'millIfLandPreventCombatDamage',
        'sacrificeUnlessExileGraveyard',
        'putMinusCounterAtEndOfCombat',
        'removePlusCounterAtEndOfCombat',
        'defendingPlayerWheel',
        'exileGraveyardAssignNoCombatDamage',
        'exchangePowerWithBlockedUntilEoc',
        'untapAndRemoveFromCombat',
        'dealDamageToEachBlockingCreature',
        'putPlusCounterAtEndOfCombat',
        'loseLifePerPlusCounter',
        'exileBlockedPlayThisTurn',
        'untapAllExtraCombatPhase',
        'preventCombatDamageBySelf',
        'preventCombatDamageToAndBySelf',
        'ifControlAnotherNonHumanPump',
        'blockingCreaturesGetMinus',
        'blockOrBlockedGainWither',
        'removeAllMinusCountersFromSelf',
        'pumpPerSubtypeYouControl',
        'regenerateSelfTrigger',
        // Landfall
        'landfallExileOtherReturnNextEnd',
        'landfallCounterIfDesertGrantKeywords',
        'landfallExileTopUntilNonlandCast',
        'landfallTapFreezeIfIsland',
        'landfallPumpIfPower4FirstStrike',
        'landfallCounterOrTwoIfForest',
        'landfallAnyManaIfLocusCounter',
        'landfallSetBasePtUntilEot',
        'landfallDamageEachOpponentIfMountainMana',
        'landfallCountersOnTargetSubtype',
        'landfallReturnNonlandOrBattlefieldIfPlains',
        'landfallGainFlyingAndLife',
        'landfallQuestCounterImpulseAndMana',
        'landfallDrawFirstTimeRevealCreature',
        'landfallMayReturnSelfFromGraveyard',
        'landfallAnimateLand33Haste',
        'landfallPutCountersAndVigilance',
        // Dies / Leaves / Sacrifice / GainLife / Draw / Upkeep / Combat
        'diesMoveCountersToTarget',
        'diesIfNotBlockingDrawCard',
        'diesTargetCreatureExplores',
        'diesGainLifeEqualToToughness',
        'diesPutCountersEqualToPower',
        'diesIfGreaterPowerPutDiffCounters',
        'diesDrawIfAttackingElseDamageOpponents',
        'diesGainLifeIfSubtypePutCounter',
        'diesReturnCreatureMvLeqPower',
        'diesReturnCreatureMvLeqN',
        'diesExileWithHitCounter',
        'diesDrawPerCounter',
        'diesDealDamageEqualToPower',
        'leavesOpponentLosesLifeEqualToPower',
        'diesExileTopPlayUntilNextEnd',
        'gainLifePutCounterAndScry',
        'gainLifePutCounterCreatureOrEnchantment',
        'gainLifePutThatManyCountersSubtype',
        'gainLifePutCountersMultiSubtypes',
        'gainLifePutCounterOrThreeIfParty',
        'gainLifeRibbonCountersUntap',
        'gainLifeExploreDestroyAt20',
        'drawPutForeshadowCounter',
        'leavesDrawPerPlusCounter',
        'drawFifthBuffTeamByHand',
        'drawTenthDrawFiveGainFive',
        'opponentDrawsDamage',
        'upkeepTapUnlessPayLife',
        'upkeepRemoveOilCounterOrLose',
        'attackPayOilUntapAndPump',
        'combatBeginPayOilGrantKeywordChoice',
        'attacksOpponentsLoseLifePerOtherAttacker',
        'attacksCreateTokenCopyOfExiled',
        'combatDamageLookHandDiscard',
        'sacrificeFoodPumpPerQuestCounter',
        'sacrificeClueTargetCantBeBlocked',
        'sacrificeFoodExplore',
        'sacrificeFoodCreateTappedTreasure',
        'nontokenCreatureDiesCreateTappedTreasure',
        'triggerReturnSelfFromGraveyard',
        'putPhyresisCounterDrawOrScry',
        'etbOrLeavesExileTopPlayThisTurn',
      ]),
      target: TargetSpecSchema,
      sourceNoun: SourceNounSchema.optional(),
      amount: z.int().min(0).max(30).optional(),
      secondAmount: z.int().min(0).max(30).optional(),
      powerDelta: z.int().min(-20).max(20).optional(),
      toughnessDelta: z.int().min(-20).max(20).optional(),
      subtype: SubtypeTextSchema.optional(),
      secondSubtype: SubtypeTextSchema.optional(),
      counterName: CounterTextSchema.optional(),
      manaCode: ManaTextSchema.optional(),
      may: z.boolean().optional(),
      excludeSubtype: SubtypeTextSchema.optional(),
    }),
    render: (effect, ctx) => {
      const self = sourceLabel(effect.sourceNoun, ctx.cardName);
      switch (effect.mode) {
        case 'opusPump': {
          const p1 = formatSigned(effect.powerDelta ?? 1);
          const t1 = formatSigned(effect.toughnessDelta ?? 1);
          const p2 = formatSigned(effect.amount ?? 2);
          const t2 = formatSigned(effect.secondAmount ?? 2);
          return `${self} gets ${p1}/${t1} until end of turn. If five or more mana was spent to cast that spell, ${self} gets ${p2}/${t2} until end of turn instead.`;
        }
        case 'opusCounters': {
          const c1 = effect.amount ?? 1;
          const c2 = effect.secondAmount ?? 2;
          return `Put ${c1 === 1 ? 'a' : numberWord(c1)} +1/+1 ${c1 === 1 ? 'counter' : 'counters'} on ${self}. If five or more mana was spent to cast that spell, put ${numberWord(c2)} +1/+1 counters on ${self} instead.`;
        }
        case 'opusLoot':
          return 'Draw a card. Then discard a card unless five or more mana was spent to cast that spell.';
        case 'opusBurnEachOpponent': {
          const d1 = effect.amount ?? 1;
          const d2 = effect.secondAmount ?? 3;
          return `${self} deals ${d1} damage to each opponent. If five or more mana was spent to cast that spell, ${self} deals ${d2} damage to each opponent instead.`;
        }
        case 'opusCounterAndRedMana':
          return `Put a +1/+1 counter on ${self}. If five or more mana was spent to cast that spell, add an amount of {R} equal to ${self}'s power.`;
        case 'opusPumpOrCounters': {
          const n = effect.amount ?? 3;
          return `${self} gets +${n}/+0 until end of turn. If five or more mana was spent to cast that spell, put ${numberWord(n)} +1/+1 counters on ${self} instead.`;
        }
        case 'opusPumpAndImpulse':
          return `${self} gets +1/+0 until end of turn. If five or more mana was spent to cast that spell, exile the top card of your library. You may play that card until the end of your next turn.`;
        case 'opusMill': {
          const m1 = effect.amount ?? 3;
          const m2 = effect.secondAmount ?? 10;
          return `Target player mills ${numberWord(m1)} cards. If five or more mana was spent to cast that spell, that player mills ${numberWord(m2)} cards instead.`;
        }
        case 'opusPumpAndDoubleStrike':
          return `${self} gets +1/+1 until end of turn. If five or more mana was spent to cast that spell, ${self} also gains double strike until end of turn.`;
        case 'millIfLandPreventCombatDamage':
          return `Mill a card. If a land card was milled this way, prevent all combat damage ${self} would deal this turn.`;
        case 'sacrificeUnlessExileGraveyard':
          return 'Sacrifice it unless you exile a card from your graveyard.';
        case 'putMinusCounterAtEndOfCombat':
          return 'Put a -1/-1 counter on it at end of combat.';
        case 'removePlusCounterAtEndOfCombat':
          return 'Remove a +1/+1 counter from it at end of combat.';
        case 'defendingPlayerWheel':
          return 'Defending player discards all the cards in their hand, then draws that many cards.';
        case 'exileGraveyardAssignNoCombatDamage':
          return `Any player may exile a card from their graveyard. If a player does, ${self} assigns no combat damage this turn.`;
        case 'exchangePowerWithBlockedUntilEoc':
          return "Exchange its power and the power of target creature it's blocking until end of combat.";
        case 'untapAndRemoveFromCombat':
          return effect.may === true
            ? `You may untap ${self} and remove it from combat.`
            : `Untap ${self} and remove it from combat.`;
        case 'dealDamageToEachBlockingCreature':
          return `It deals ${effect.amount ?? 1} damage to each creature blocking it.`;
        case 'putPlusCounterAtEndOfCombat':
          return `Put a +1/+1 counter on ${self} at end of combat.`;
        case 'loseLifePerPlusCounter':
          return 'You lose 1 life for each +1/+1 counter on it.';
        case 'exileBlockedPlayThisTurn':
          return 'You may exile it. You may play that card from exile this turn.';
        case 'untapAllExtraCombatPhase':
          return 'Untap each creature you control. After this phase, there is an additional combat phase.';
        case 'preventCombatDamageBySelf':
          return 'Prevent all combat damage that would be dealt by it this turn.';
        case 'preventCombatDamageToAndBySelf':
          return 'Prevent all combat damage that would be dealt to and dealt by it this turn.';
        case 'ifControlAnotherNonHumanPump':
          return `If you control another non-Human creature, ${self} gets +1/+1 until end of turn.`;
        case 'blockingCreaturesGetMinus': {
          const p = formatSigned(effect.powerDelta ?? -5);
          const t = formatSigned(effect.toughnessDelta ?? -5);
          return `Each creature blocking it gets ${p}/${t} until end of turn.`;
        }
        case 'blockOrBlockedGainWither':
          return 'That creature gains wither until end of turn.';
        case 'removeAllMinusCountersFromSelf':
          return 'Remove all -1/-1 counters from it.';
        case 'pumpPerSubtypeYouControl':
          return `It gets +1/+1 until end of turn for each ${effect.subtype ?? 'Spider'} you control.`;
        case 'regenerateSelfTrigger':
          return 'Regenerate it.';
        case 'landfallExileOtherReturnNextEnd':
          return "Exile up to one other target creature you control. Return that card to the battlefield under its owner's control at the beginning of the next end step.";
        case 'landfallCounterIfDesertGrantKeywords':
          return 'Put a +1/+1 counter on target creature. If that land is a Desert, that creature gains vigilance, hexproof, and haste until end of turn.';
        case 'landfallExileTopUntilNonlandCast':
          return 'Exile cards from the top of your library until you exile a nonland card. You may cast that card this turn.';
        case 'landfallTapFreezeIfIsland':
          return "Tap target creature an opponent controls. If that land is an Island, that creature doesn't untap during its controller's next untap step.";
        case 'landfallPumpIfPower4FirstStrike':
          return 'Target creature gets +1/+1 until end of turn. Then if that creature has power 4 or greater, it gains first strike until end of turn.';
        case 'landfallCounterOrTwoIfForest':
          return `Put a +1/+1 counter on ${self}. If that land is a Forest, put two +1/+1 counters on ${self} instead.`;
        case 'landfallAnyManaIfLocusCounter':
          return `Add one mana of any color. If it was a Locus or Sphere land, put a +1/+1 counter on ${self}.`;
        case 'landfallSetBasePtUntilEot':
          return `You may have ${self}'s base power and toughness become ${effect.amount ?? 4}/${effect.secondAmount ?? 2} until end of turn.`;
        case 'landfallDamageEachOpponentIfMountainMana':
          return `${self} deals 1 damage to each opponent. If that land is a Mountain, add {R}.`;
        case 'landfallCountersOnTargetSubtype':
          return `Put ${numberWord(effect.amount ?? 4)} +1/+1 counters on target ${effect.subtype ?? 'Plant'} you control.`;
        case 'landfallReturnNonlandOrBattlefieldIfPlains':
          return 'You may return target nonland permanent card from your graveyard to your hand. If that land is a Plains, you may return that nonland permanent card to the battlefield instead.';
        case 'landfallGainFlyingAndLife':
          return `${self} gains flying until end of turn and you gain ${effect.amount ?? 1} life.`;
        case 'landfallQuestCounterImpulseAndMana':
          return `Put a quest counter on ${self}. Then exile cards from the top of your library until you exile a nonland card. You may play that card this turn. If ${self} has five or more quest counters on it, add {R}{R}.`;
        case 'landfallDrawFirstTimeRevealCreature':
          return 'Draw a card. Then if this is the first time this ability has resolved this turn, reveal cards from the top of your library until you reveal a creature card. Put that card onto the battlefield and the rest on the bottom of your library in a random order.';
        case 'landfallMayReturnSelfFromGraveyard':
          return `You may pay ${effect.manaCode ?? '{1}{G}{U}'}. If you do, return this card from your graveyard to your hand.`;
        case 'landfallAnimateLand33Haste':
          return "You may have target land you control become a 3/3 Elemental creature with haste until end of turn. It's still a land.";
        case 'landfallPutCountersAndVigilance':
          return `Put ${numberWord(effect.amount ?? 2)} +1/+1 counters on target creature you control. It gains vigilance until end of turn.`;
        case 'diesMoveCountersToTarget':
          return effect.target.kind === 'noTarget'
            ? `If it had counters on it, put its counters on ${self}.`
            : 'If it had counters on it, put those counters on target creature you control.';
        case 'diesIfNotBlockingDrawCard':
          return "If it wasn't blocking, draw a card.";
        case 'diesTargetCreatureExplores':
          return 'Target creature you control explores.';
        case 'diesGainLifeEqualToToughness':
          return 'You gain life equal to its toughness.';
        case 'diesPutCountersEqualToPower':
          return `You may put X +1/+1 counters on ${self}, where X is that creature's power.`;
        case 'diesIfGreaterPowerPutDiffCounters':
          return `If it had power greater than ${self}'s power, put a number of +1/+1 counters on ${self} equal to the difference.`;
        case 'diesDrawIfAttackingElseDamageOpponents':
          return `Draw a card if it was attacking. Otherwise, ${self} deals 1 damage to each opponent.`;
        case 'diesGainLifeIfSubtypePutCounter':
          return `You gain 1 life. If that creature was ${withArt(effect.subtype ?? 'Elemental')}, put a +1/+1 counter on ${self}.`;
        case 'diesReturnCreatureMvLeqPower': {
          const ex = effect.excludeSubtype !== undefined ? `non-${effect.excludeSubtype} ` : '';
          return `Return another target ${ex}creature card with mana value less than or equal to ${self}'s power from your graveyard to the battlefield.`;
        }
        case 'diesReturnCreatureMvLeqN': {
          const mv = effect.amount ?? 3;
          return `Return another target creature card with mana value ${mv} or less from your graveyard to the battlefield.`;
        }
        case 'diesExileWithHitCounter':
          return 'Exile it with a hit counter on it.';
        case 'diesDrawPerCounter': {
          const c = effect.counterName ?? '-1/-1';
          return `Draw a card for each ${c} counter on it.`;
        }
        case 'diesDealDamageEqualToPower':
          return 'It deals damage equal to its power to any target.';
        case 'leavesOpponentLosesLifeEqualToPower':
          return 'Target opponent loses life equal to its power.';
        case 'diesExileTopPlayUntilNextEnd':
          return 'Exile the top card of your library. Until the end of your next turn, you may play that card.';
        case 'gainLifePutCounterAndScry':
          return `Put a +1/+1 counter on ${self} and scry ${effect.amount ?? 1}.`;
        case 'gainLifePutCounterCreatureOrEnchantment':
          return 'Put a +1/+1 counter on target creature or enchantment you control.';
        case 'gainLifePutThatManyCountersSubtype':
          return `Put that many +1/+1 counters on target ${effect.subtype ?? 'Halfling'} or ${effect.secondSubtype ?? 'Treefolk'}.`;
        case 'gainLifePutCountersMultiSubtypes':
          return 'Put a +1/+1 counter on each Pest, Bat, Insect, Snake, and Spider you control.';
        case 'gainLifePutCounterOrThreeIfParty':
          return 'Put a +1/+1 counter on target creature you control. If you have a full party, put three +1/+1 counters on that creature instead.';
        case 'gainLifeRibbonCountersUntap':
          return `Put that many ribbon counters on ${self}. Then if there are three or more ribbon counters on ${self}, remove those counters and untap it.`;
        case 'gainLifeExploreDestroyAt20':
          return `${self} explores. Then destroy all other creatures if its power is exactly 20.`;
        case 'drawPutForeshadowCounter':
          return `Put a foreshadow counter on ${self}.`;
        case 'leavesDrawPerPlusCounter':
          return 'Draw a card for each +1/+1 counter on it.';
        case 'drawFifthBuffTeamByHand':
          return `${self} and Drakes you control each get +X/+X until end of turn, where X is the number of cards in your hand.`;
        case 'drawTenthDrawFiveGainFive':
          return 'You draw five cards and gain 5 life.';
        case 'opponentDrawsDamage':
          return `${self} deals ${effect.amount ?? 1} damage to them.`;
        case 'upkeepTapUnlessPayLife':
          return `Tap ${self} unless you pay ${effect.amount ?? 1} life.`;
        case 'upkeepRemoveOilCounterOrLose':
          return `Remove an oil counter from ${self}. Then if it has no oil counters on it, you lose the game.`;
        case 'attackPayOilUntapAndPump':
          return 'You may remove an oil counter from it. If you do, untap it and it gets +1/+1 until end of turn.';
        case 'combatBeginPayOilGrantKeywordChoice':
          return `You may remove an oil counter from ${self}. When you do, target creature you control gains your choice of flying, vigilance, deathtouch, or lifelink until end of turn.`;
        case 'attacksOpponentsLoseLifePerOtherAttacker':
          return 'Each opponent loses X life, where X is the number of other attacking creatures.';
        case 'attacksCreateTokenCopyOfExiled':
          return 'Create a tapped and attacking token that is a copy of the exiled card. Sacrifice that token at the beginning of the next end step.';
        case 'combatDamageLookHandDiscard':
          return "Look at that player's hand and choose a card from it. The player discards that card.";
        case 'sacrificeFoodPumpPerQuestCounter':
          return `Target creature you control gets +X/+X until end of turn, where X is the number of quest counters on ${self}.`;
        case 'sacrificeClueTargetCantBeBlocked':
          return "Target creature can't be blocked this turn.";
        case 'sacrificeFoodExplore':
          return `${self} explores.`;
        case 'sacrificeFoodCreateTappedTreasure':
          return 'Create a tapped Treasure token.';
        case 'nontokenCreatureDiesCreateTappedTreasure':
          return 'You create a tapped Treasure token.';
        case 'triggerReturnSelfFromGraveyard':
          return 'You may return this card from your graveyard to your hand.';
        case 'putPhyresisCounterDrawOrScry':
          return `Put a phyresis counter on ${self}. Then draw a card if it has seven or more phyresis counters on it. If it doesn't, scry 1.`;
        case 'etbOrLeavesExileTopPlayThisTurn':
          return 'Exile the top card of your library. Until end of turn, you may play that card.';
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: PARETO44D_HAND_TARGETS,
      checkParams: noParams,
    },
    listings: { targetCount: true, anyNumberTarget: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // =========================================================================
  // 3. ACTIVATED ABILITIES (PAUPER CUBE + OIL/COUNTER + SACRIFICE + DISCARD + TOKENS)
  // =========================================================================
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto44dActivatedAbilityAction'),
      mode: z.enum([
        // Pauper Cube iconic activations
        'cryptRatsBlackXDamage',
        'dealDamageTargetAndSelf',
        'dealDamageSubtypeCountTargetAndSelf',
        'sacAnotherBecomeDragon44FlyingHaste',
        'eachControllerNamedDraws',
        'channelCounterUnlessPays',
        'preventCombatDamageToAndBySelf',
        // Oil & counter activations
        'millEqualToOilCounters',
        'removeCounterCreateGolemToken',
        'removeCountersCreateKrakenToken',
        'removeCountersCreateSaprolingToken',
        'removeHealingCounterPrevent1',
        'removeXCountersAddXMana',
        'removeCounterAddAnyColorMana',
        'removeAllCountersTargetGetsMinus',
        'removeIndestructibleDistributeCounters',
        'removeIndestructibleDeal7ToUpToThree',
        'removeIndestructibleCopyPermanentSpell3',
        // Sacrifice-scaled activations
        'sacCreatureGainLifeToughnessDraw',
        'sacCreatureAddBlackManaValue',
        'sacCreatureMillPower',
        'sacCreatureDrawPowerDiscard3',
        'sacCreatureRevealPowerOneToHandExileRest',
        'sacCreaturePutCountersPower',
        'sacCreatureGainTrampleIfSubtypeDrawLoseLife',
        'sacCreatureGainLifeAndCountersPower',
        'sacCreatureOpponentGainsControlSelf',
        'sacCreatureDrawAndSoulCounter',
        'sacSelfOpponentsLosePerSoulCounter',
        'sacCreatureDamageRedManaSymbols',
        'sacCreatureTargetCantAttack',
        'sacSubtypeCreateXSubtypes',
        'sacCreatureAddThreeAnyCombination',
        'sacTokensSurveilDrawGainLife',
        'sacSubtypeReturnSelfAndOtherCreature',
        // Discard-cost activations
        'discardPreventAllDamageToSelf',
        'discardGainShroudAndUnblockable',
        'discardGainFlyingAndProtection',
        'discardGainTwoLifePerHand',
        'discardChromiumTransform',
        'discardCastCreatureFromGraveyard',
        'discardTargetCantBeBlockedExceptArtifactRed',
        'discardReturnSelfWithFinality',
        'discardDeal2Divided',
        'discardAddTripleBlack',
        // Token-creating activations
        'createXSnakeTokens',
        'createTokenDestroyAtEndStep',
        'createButterflyAtEndStep',
        'createTokenCopyOfTokenEnteredThisTurn',
        'createTokensEqualToExiledCount',
        'createTokenEqualToPaidLife',
        'createTokenExileSelfGraveyardSacEndStep',
        'createEnergyConstructToken',
        'createCatAndDrain',
        'createReliquaryDragon',
        'createWoodWallToken',
        'createFractalPutCountersDiffLands',
        'createWurmTokenReducedByMaxPower',
        'createTokenCopyExiledFromHand',
        'createCustomCreatureToken',
        'damageTargetCreatureSourceIsBlocking',
        'anzragMustBeBlockedThisTurn',
      ]),
      target: TargetSpecSchema,
      sourceNoun: SourceNounSchema.optional(),
      amount: z.int().min(0).max(30).optional(),
      secondAmount: z.int().min(0).max(30).optional(),
      subtype: SubtypeTextSchema.optional(),
      tokenName: z.string().min(1).max(32).optional(),
      tokenColors: z.array(ColorSchema).max(5).optional(),
      tokenSubtypes: z.array(SubtypeTextSchema).max(3).optional(),
      tokenPower: z.int().min(0).max(20).optional(),
      tokenToughness: z.int().min(0).max(20).optional(),
      tokenArtifact: z.boolean().optional(),
      tokenKeywords: z.array(GrantableKeywordSchema).max(4).optional(),
      countFrom: z.literal('chosenX').optional(),
    }),
    render: (effect, ctx) => {
      const self = sourceLabel(effect.sourceNoun, ctx.cardName);
      switch (effect.mode) {
        case 'cryptRatsBlackXDamage':
          return `${self} deals X damage to each creature and each player. Spend only black mana on X.`;
        case 'dealDamageTargetAndSelf': {
          const d1 = effect.amount ?? 1;
          const d2 = effect.secondAmount ?? 1;
          const tgt = effect.target.kind === 'targetCreature' ? 'target creature' : 'any target';
          return `${self} deals ${d1} damage to ${tgt} and ${d2} damage to you.`;
        }
        case 'dealDamageSubtypeCountTargetAndSelf':
          return `${self} deals X damage to target creature and X damage to you, where X is the number of ${pluralSubtype(effect.subtype ?? 'Goblin')} on the battlefield.`;
        case 'sacAnotherBecomeDragon44FlyingHaste':
          return `Until end of turn, ${self} becomes a Dragon with base power and toughness 4/4, flying, and haste.`;
        case 'eachControllerNamedDraws':
          return `Each player who controls a permanent named ${ctx.cardName} draws a card.`;
        case 'channelCounterUnlessPays':
          return `Counter target spell or ability unless its controller pays {${effect.amount ?? 3}}.`;
        case 'preventCombatDamageToAndBySelf':
          return `Prevent all combat damage that would be dealt to and dealt by ${self} this turn.`;
        case 'millEqualToOilCounters':
          return `Target player mills X cards, where X is the number of oil counters on ${self}.`;
        case 'removeCounterCreateGolemToken':
          return 'Create a 3/3 colorless Phyrexian Golem artifact creature token.';
        case 'removeCountersCreateKrakenToken':
          return 'Create an 8/8 blue Kraken creature token.';
        case 'removeCountersCreateSaprolingToken':
          return 'Create a 1/1 green Saproling creature token.';
        case 'removeHealingCounterPrevent1':
          return `Prevent the next 1 damage that would be dealt to ${self} this turn.`;
        case 'removeXCountersAddXMana':
          return 'Add X mana of any one color.';
        case 'removeCounterAddAnyColorMana':
          return 'Add one mana of any color.';
        case 'removeAllCountersTargetGetsMinus':
          return 'Target creature gets -1/-1 until end of turn for each +1/+1 counter removed this way.';
        case 'removeIndestructibleDistributeCounters':
          return 'Distribute eight +1/+1 counters among any number of target creatures you control. They gain trample until end of turn.';
        case 'removeIndestructibleDeal7ToUpToThree':
          return 'It deals 7 damage to each of up to three targets.';
        case 'removeIndestructibleCopyPermanentSpell3':
          return 'Copy target permanent spell you control three times.';
        case 'sacCreatureGainLifeToughnessDraw':
          return "You gain life equal to the sacrificed creature's toughness. Draw a card.";
        case 'sacCreatureAddBlackManaValue':
          return "Add an amount of {B} equal to the sacrificed creature's mana value.";
        case 'sacCreatureMillPower':
          return "Target player mills cards equal to the sacrificed creature's power.";
        case 'sacCreatureDrawPowerDiscard3':
          return "Draw cards equal to the sacrificed creature's power, then discard three cards.";
        case 'sacCreatureRevealPowerOneToHandExileRest':
          return "Reveal a number of cards from the top of your library equal to the sacrificed creature's power. Put one into your hand and exile the rest.";
        case 'sacCreaturePutCountersPower':
          return `Put X +1/+1 counters on ${self}, where X is the sacrificed creature's power.`;
        case 'sacCreatureGainTrampleIfSubtypeDrawLoseLife':
          return `${self} gains trample until end of turn. If you sacrificed a ${effect.subtype ?? 'Klingon'} this way, you draw a card and lose 1 life.`;
        case 'sacCreatureGainLifeAndCountersPower':
          return "You gain X life and put X +1/+1 counters on target creature you control, where X is the sacrificed creature's power.";
        case 'sacCreatureOpponentGainsControlSelf':
          return `Target opponent gains control of ${self}.`;
        case 'sacCreatureDrawAndSoulCounter':
          return `Draw a card and put a soul counter on ${self}.`;
        case 'sacSelfOpponentsLosePerSoulCounter':
          return `Each opponent loses life equal to the number of soul counters on ${self}.`;
        case 'sacCreatureDamageRedManaSymbols':
          return `${self} deals damage to any target equal to the number of red mana symbols in the sacrificed creature's mana cost.`;
        case 'sacCreatureTargetCantAttack':
          return "Target creature can't attack this turn.";
        case 'sacSubtypeCreateXSubtypes': {
          const st = effect.subtype ?? 'Rat';
          return `Create X 1/1 black ${st} creature tokens, where X is the number of ${pluralSubtype(st)} you control.`;
        }
        case 'sacCreatureAddThreeAnyCombination':
          return 'Add three mana in any combination of colors.';
        case 'sacTokensSurveilDrawGainLife':
          return 'Surveil 2, then draw two cards. You gain 2 life.';
        case 'sacSubtypeReturnSelfAndOtherCreature':
          return 'Return this card and up to one other target creature card from your graveyard to the battlefield.';
        case 'discardPreventAllDamageToSelf':
          return `Prevent all damage that would be dealt to ${self} this turn.`;
        case 'discardGainShroudAndUnblockable':
          return `${self} gains shroud until end of turn and can't be blocked this turn.`;
        case 'discardGainFlyingAndProtection':
          return `${self} gains flying and protection from green and from white until end of turn.`;
        case 'discardGainTwoLifePerHand':
          return 'You gain 2 life for each card in your hand.';
        case 'discardChromiumTransform':
          return `Until end of turn, ${self} becomes a Human with base power and toughness 1/1, loses all abilities, and gains hexproof. It can't be blocked this turn.`;
        case 'discardCastCreatureFromGraveyard':
          return 'You may cast a creature spell from your graveyard this turn.';
        case 'discardTargetCantBeBlockedExceptArtifactRed':
          return "Target creature can't be blocked this turn except by artifact creatures and/or red creatures.";
        case 'discardReturnSelfWithFinality':
          return 'Return this card from your graveyard to the battlefield with a finality counter on it.';
        case 'discardDeal2Divided':
          return `${self} deals 2 damage divided as you choose among one or two targets.`;
        case 'discardAddTripleBlack':
          return 'Add {B}{B}{B}.';
        case 'createXSnakeTokens':
          return 'Create X 1/1 green Snake creature tokens.';
        case 'createTokenDestroyAtEndStep':
          return 'Create a 1/1 colorless Insect artifact creature token with flying and haste named Hornet. Destroy it at the beginning of the next end step.';
        case 'createButterflyAtEndStep':
          return 'Create a 1/1 green Insect creature token with flying named Butterfly at the beginning of the next end step.';
        case 'createTokenCopyOfTokenEnteredThisTurn':
          return "Create a tapped token that's a copy of target token that entered this turn.";
        case 'createTokensEqualToExiledCount':
          return `Put each card exiled with ${self} into its owner's graveyard, then create a 2/2 colorless Robot artifact creature token for each card put into a graveyard this way. Sacrifice ${self}.`;
        case 'createTokenEqualToPaidLife':
          return `Create an X/X black Phyrexian Minion creature token, where X is the life paid as ${self} entered.`;
        case 'createTokenExileSelfGraveyardSacEndStep':
          return "Create a token that's a copy of this card. Sacrifice it at the beginning of the next end step.";
        case 'createEnergyConstructToken':
          return 'Create a 6/12 colorless Construct artifact creature token with trample.';
        case 'createCatAndDrain':
          return 'Create a 1/1 black Cat creature token. Each opponent loses 1 life and you gain 1 life.';
        case 'createReliquaryDragon':
          return 'Create a 4/4 Dragon creature token named Reliquary Dragon that is all colors with flying, lifelink, and "When this token enters, it deals 3 damage to any target."';
        case 'createWoodWallToken':
          return 'Create a 0/1 green Wall creature token with defender named Wood.';
        case 'createFractalPutCountersDiffLands':
          return 'Create a 0/0 green and blue Fractal creature token. Put X +1/+1 counters on it, where X is the number of differently named lands you control.';
        case 'createWurmTokenReducedByMaxPower':
          return 'Create a 4/4 green Wurm creature token. This ability costs {X} less to activate, where X is the greatest power among Wurms you control.';
        case 'createTokenCopyExiledFromHand':
          return "Create a token that's a copy of the exiled card. X is the mana value of that card.";
        case 'createCustomCreatureToken': {
          const p = effect.tokenPower ?? 1;
          const t = effect.tokenToughness ?? 1;
          const cols =
            effect.tokenColors === undefined || effect.tokenColors.length === 0
              ? 'colorless'
              : effect.tokenColors.map((c) => COLOR_WORDS[c]).join(' and ');
          const subs = (effect.tokenSubtypes ?? ['Soldier']).join(' ');
          const art = effect.tokenArtifact === true ? 'artifact ' : '';
          const kws =
            effect.tokenKeywords !== undefined && effect.tokenKeywords.length > 0
              ? ` with ${effect.tokenKeywords.map(kwName).join(' and ')}`
              : '';
          return `Create a ${p}/${t} ${cols} ${subs} ${art}creature token${kws}.`;
        }
        case 'damageTargetCreatureSourceIsBlocking':
          return `${self} deals ${effect.amount ?? 1} damage to target creature it's blocking.`;
        case 'anzragMustBeBlockedThisTurn':
          return `${self} must be blocked each combat this turn if able.`;
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: PARETO44D_HAND_TARGETS,
      checkParams: noParams,
    },
    listings: { targetCount: true, anyNumberTarget: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
