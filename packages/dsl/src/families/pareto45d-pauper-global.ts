/**
 * Pareto 45D — CR-faithful parameterized DSL effect family closing the
 * remaining non-`dis` blockers in The Pauper Cube (`pauper-cube-v1.json`) and
 * top disjoint global Scryfall Paper 30k clusters (Prepare, Omen,
 * Spacecraft/Station, Warp, Sneak, Spectacle, Blitz, Provoke, Escape, Bargain,
 * Spree, Craft, Void, Plot, Freerunning, Firebending, Enlist, Learn, Casualty,
 * Phasing, Emerge, Doctor's companion, declare-attackers combat spells, and
 * sacrifice-creature spells).
 *
 * Consolidated into a single parameterized effect kind
 * (`pareto45dPauperGlobalAction`) so the `Effect` union stays well below
 * TypeScript's TS2590 constituent limit.
 */
import { z } from 'zod';
import { TargetSpecSchema } from '../targets';
import { numberWord } from '../text-util';
import { GRANTABLE_KEYWORD_PRINT_NAMES, GrantableKeywordSchema } from '../vocabulary';
import { defineEffectKind } from './family';

const noParams = () => [];

const PARETO45D_TARGETS = [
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
  'targetPlayer',
  'targetOpponent',
  'targetCardInYourGraveyard',
  'targetCardInAGraveyard',
  'targetCardInOpponentsGraveyard',
] as const;

const ManaCodeSchema = z.string().regex(/^(?:\{(?:[0-9]+|X|[WUBRGC]|[WUBRG]\/[WUBRG])\})+$/u);
const SourceNounSchema = z.enum([
  'creature',
  'artifact',
  'enchantment',
  'permanent',
  'spacecraft',
  'cardName',
  'shortName',
]);
const PronounSchema = z.enum(['none', 'it', 'he', 'she', 'they']);

const CraftMaterialSchema = z.enum([
  'creature',
  'twoCreatures',
  'artifact',
  'twoArtifacts',
  'oneOrMoreArtifacts',
  'enchantment',
  'land',
  'island',
  'cave',
  'dinosaur',
  'gnome',
  'pirate',
  'permanent',
  'twoSharingCardType',
]);

type SourceNoun45d = z.infer<typeof SourceNounSchema>;

function sourceLabel(noun: SourceNoun45d | undefined, cardName: string): string {
  if (noun === 'cardName') return cardName;
  if (noun === 'shortName') {
    const comma = cardName.indexOf(',');
    if (comma > 0) return cardName.slice(0, comma);
    return cardName;
  }
  if (noun === 'artifact') return 'this artifact';
  if (noun === 'enchantment') return 'this enchantment';
  if (noun === 'permanent') return 'this permanent';
  if (noun === 'spacecraft') return 'this Spacecraft';
  return 'this creature';
}

function formatSigned(n: number): string {
  return n < 0 ? String(n) : `+${String(n)}`;
}

function kwName(kw: z.infer<typeof GrantableKeywordSchema>): string {
  return GRANTABLE_KEYWORD_PRINT_NAMES[kw];
}

function capitalize(text: string): string {
  return text.length === 0 ? text : text[0]!.toUpperCase() + text.slice(1);
}

function repeatRedMana(count: number): string {
  return '{R}'.repeat(Math.max(1, count));
}

function craftMaterialClause(
  material: z.infer<typeof CraftMaterialSchema>,
  sourceNoun: SourceNoun45d | undefined,
): { readonly label: string; readonly clause: string } {
  const selfText = sourceNoun === 'enchantment' ? 'this enchantment' : 'this artifact';
  switch (material) {
    case 'creature':
      return {
        label: 'creature',
        clause: `Exile ${selfText}, Exile a creature you control or a creature card from your graveyard`,
      };
    case 'twoCreatures':
      return {
        label: 'two creatures',
        clause: `Exile ${selfText}, Exile the two from among creatures you control and/or creature cards in your graveyard`,
      };
    case 'artifact':
      return {
        label: 'artifact',
        clause: `Exile ${selfText}, Exile another artifact you control or an artifact card from your graveyard`,
      };
    case 'twoArtifacts':
      return {
        label: 'two artifacts',
        clause: `Exile ${selfText}, Exile the two from among other artifacts you control and/or artifact cards in your graveyard`,
      };
    case 'oneOrMoreArtifacts':
      return {
        label: 'one or more artifacts',
        clause: `Exile ${selfText}, Exile the one or more from among other artifacts you control and/or artifact cards in your graveyard`,
      };
    case 'enchantment':
      return {
        label: 'enchantment',
        clause: `Exile ${selfText}, Exile an enchantment you control or an enchantment card from your graveyard`,
      };
    case 'land':
      return {
        label: 'land',
        clause: `Exile ${selfText}, Exile a land you control or a land card from your graveyard`,
      };
    case 'island':
      return {
        label: 'Island',
        clause: `Exile ${selfText}, Exile an Island you control or an Island card from your graveyard`,
      };
    case 'cave':
      return {
        label: 'Cave',
        clause: `Exile ${selfText}, Exile a Cave you control or a Cave card from your graveyard`,
      };
    case 'dinosaur':
      return {
        label: 'Dinosaur',
        clause: `Exile ${selfText}, Exile a Dinosaur you control or a Dinosaur card from your graveyard`,
      };
    case 'gnome':
      return {
        label: 'Gnome',
        clause: `Exile ${selfText}, Exile a Gnome you control or a Gnome card from your graveyard`,
      };
    case 'pirate':
      return {
        label: 'Pirate',
        clause: `Exile ${selfText}, Exile a Pirate you control or a Pirate card from your graveyard`,
      };
    case 'permanent':
      return {
        label: 'permanent',
        clause: `Exile ${selfText}, Exile another permanent you control or a permanent card from your graveyard`,
      };
    case 'twoSharingCardType':
      return {
        label: 'two that share a card type',
        clause: `Exile ${selfText}, Exile the two from among other permanents you control and/or cards from your graveyard`,
      };
  }
}

export const pareto45dPauperGlobalFamily = [
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto45dPauperGlobalAction'),
      mode: z.enum([
        // Spell, modal, Bargain, Void, Spree, alternative-cost & Learn modes
        'counterUnlessPays',
        'pumpKeywordAndCounter',
        'bargainPump',
        'bargainDamage',
        'bargainExileOrDestroy',
        'bargainDrawScry',
        'voidDamage',
        'voidPump',
        'voidDrawLoseLife',
        'voidSurveilDraw',
        'spectaclePrefix',
        'sneakPrefix',
        'freerunningPrefix',
        'plotPrefix',
        'casualtyPrefix',
        'learnAction',
        'declareAttackersRestriction',
        'sacrificeCreatureCostDraw',
        'sacrificeCreatureCostMana',
        'sacrificeCreatureCostDiscard',
        'spreeRabbitTransform',
        'spreeExchangeControl',
        'spreeDesertSearch',
        'spreeLandElemental',
        // Permanent/creature keyword & trigger mechanics
        'flagbearerRedirect',
        'blitzKeyword',
        'provokeTrigger',
        'warpKeyword',
        'tapAndStun',
        'escapeCounters',
        'entersPrepared',
        'becomesPrepared',
        'firebending',
        'enlist',
        'phasing',
        'emerge',
        'doctorsCompanion',
        'bestowXHydra',
        'voidEndStepCounter',
        'voidEndStepFood',
        'voidEndStepAttach',
        // Spacecraft Station & Craft transforming abilities
        'stationCharge',
        'spacecraftThresholdKeywords',
        'spacecraftThresholdTeamPump',
        'spacecraftThresholdChargeMana',
        'spacecraftEtbDamageUpToOne',
        'spacecraftEtbMillReturn',
        'spacecraftEtbRevealLands',
        'spacecraftEtbExileTopPermanents',
        'craftTransform',
      ]),
      target: TargetSpecSchema,
      amount: z.int().min(0).max(30).optional(),
      secondAmount: z.int().min(0).max(30).optional(),
      threshold: z.int().min(1).max(30).optional(),
      powerDelta: z.int().min(-20).max(20).optional(),
      toughnessDelta: z.int().min(-20).max(20).optional(),
      secondPowerDelta: z.int().min(-20).max(20).optional(),
      secondToughnessDelta: z.int().min(-20).max(20).optional(),
      keyword: GrantableKeywordSchema.optional(),
      keyword1: GrantableKeywordSchema.optional(),
      keyword2: GrantableKeywordSchema.optional(),
      keyword3: GrantableKeywordSchema.optional(),
      manaCode: ManaCodeSchema.optional(),
      sourceNoun: SourceNounSchema.optional(),
      pronoun: PronounSchema.optional(),
      craftMaterial: CraftMaterialSchema.optional(),
      printedReminder: z.literal(true).optional(),
      scryIfBargained: z.int().min(1).max(5).optional(),
      exileIfWouldDie: z.literal(true).optional(),
      mayChooseNewTargets: z.literal(true).optional(),
      exchangeType: z.enum(['creature', 'artifact', 'enchantment']).optional(),
      targetIncludesArtifact: z.literal(true).optional(),
      opponentOnly: z.literal(true).optional(),
      otherCreaturesOnly: z.literal(true).optional(),
    }),
    rules: {
      generatableTargets: [],
      handAuthoredTargets: PARETO45D_TARGETS,
      checkParams: noParams,
    },
    listings: { targetCount: true, anyNumberTarget: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
    render: (effect, ctx) => {
      const n = effect.amount ?? 1;
      const m = effect.secondAmount ?? n;
      const th = effect.threshold ?? 7;
      const src = sourceLabel(effect.sourceNoun, ctx.cardName);
      switch (effect.mode) {
        case 'counterUnlessPays':
          return `Counter target spell unless its controller pays {${String(n)}}.`;
        case 'pumpKeywordAndCounter': {
          const p = formatSigned(effect.powerDelta ?? 2);
          const t = formatSigned(effect.toughnessDelta ?? 0);
          const kw = effect.keyword ? ` and gains ${kwName(effect.keyword)}` : '';
          const cnt = effect.amount ?? 1;
          const cntText = cnt === 1 ? 'a +1/+1 counter' : `${numberWord(cnt)} +1/+1 counters`;
          return `Target creature gets ${p}/${t}${kw} until end of turn. Put ${cntText} on it.`;
        }
        case 'bargainPump': {
          const p1 = formatSigned(effect.powerDelta ?? -3);
          const t1 = formatSigned(effect.toughnessDelta ?? -3);
          const p2 = formatSigned(effect.secondPowerDelta ?? -5);
          const t2 = formatSigned(effect.secondToughnessDelta ?? -5);
          return `Target creature gets ${p1}/${t1} until end of turn. If this spell was bargained, that creature gets ${p2}/${t2} until end of turn instead.`;
        }
        case 'bargainDamage': {
          const base = `${ctx.cardName} deals ${String(n)} damage to target creature or planeswalker. If this spell was bargained, it deals ${String(m)} damage to that permanent instead.`;
          const exileTail =
            effect.exileIfWouldDie === true
              ? ' If a permanent dealt damage this way would die this turn, exile it instead.'
              : '';
          const scryTail =
            effect.scryIfBargained !== undefined
              ? ` If this spell was bargained, scry ${String(effect.scryIfBargained)}.`
              : '';
          return `${base}${exileTail}${scryTail}`;
        }
        case 'bargainExileOrDestroy':
          return 'Destroy target artifact or enchantment. If this spell was bargained, exile it instead.';
        case 'bargainDrawScry':
          return `Scry ${String(n)}, then draw ${m === 1 ? 'a card' : `${numberWord(m)} cards`}. If this spell was bargained, draw an additional card.`;
        case 'voidDamage':
          return `${ctx.cardName} deals ${String(n)} damage to any target.\nVoid — ${ctx.cardName} deals ${String(m)} damage instead if a nonland permanent left the battlefield this turn or a spell was warped this turn.`;
        case 'voidPump': {
          const p1 = formatSigned(effect.powerDelta ?? -2);
          const t1 = formatSigned(effect.toughnessDelta ?? -2);
          const p2 = formatSigned(effect.secondPowerDelta ?? -10);
          const t2 = formatSigned(effect.secondToughnessDelta ?? -10);
          return `Target creature gets ${p1}/${t1} until end of turn.\nVoid — That creature gets ${p2}/${t2} until end of turn instead if a nonland permanent left the battlefield this turn or a spell was warped this turn.`;
        }
        case 'voidDrawLoseLife':
          return `You draw ${numberWord(n)} cards and lose ${String(m)} life.\nVoid — If a nonland permanent left the battlefield this turn or a spell was warped this turn, instead you draw ${numberWord(n)} cards and each opponent loses ${String(m)} life.`;
        case 'voidSurveilDraw':
          return `Surveil ${String(n)}, then you draw a card and lose 1 life.\nVoid — If a nonland permanent left the battlefield this turn or a spell was warped this turn, draw another card.`;
        case 'spectaclePrefix': {
          const cost = effect.manaCode ?? '{R}';
          const rem =
            effect.printedReminder === true
              ? ' (You may cast this spell for its spectacle cost rather than its mana cost if an opponent lost life this turn.)'
              : '';
          return `Spectacle ${cost}${rem}`;
        }
        case 'sneakPrefix': {
          const cost = effect.manaCode ?? '{1}{B}';
          if (effect.printedReminder !== true) return `Sneak ${cost}`;
          const pronoun = effect.pronoun ?? 'none';
          const entersTail =
            pronoun === 'none'
              ? ''
              : pronoun === 'they'
                ? ' They enter tapped and attacking.'
                : ` ${capitalize(pronoun)} enters tapped and attacking.`;
          return `Sneak ${cost} (You may cast this spell for ${cost} if you also return an unblocked attacker you control to hand during the declare blockers step.${entersTail})`;
        }
        case 'freerunningPrefix': {
          const cost = effect.manaCode ?? '{1}{B}';
          const rem =
            effect.printedReminder === true
              ? ' (You may cast this spell for its freerunning cost if you dealt combat damage to a player this turn with an Assassin or commander.)'
              : '';
          return `Freerunning ${cost}${rem}`;
        }
        case 'plotPrefix': {
          const cost = effect.manaCode ?? '{2}{B}';
          const rem =
            effect.printedReminder === true
              ? ` (You may pay ${cost} and exile this card from your hand. Cast it as a sorcery on a later turn without paying its mana cost. Plot only as a sorcery.)`
              : '';
          return `Plot ${cost}${rem}`;
        }
        case 'casualtyPrefix': {
          const targetsTail =
            effect.mayChooseNewTargets === true ? ' and you may choose new targets for the copy' : '';
          const rem =
            effect.printedReminder === true
              ? ` (As you cast this spell, you may sacrifice a creature with power ${String(n)} or greater. When you do, copy this spell${targetsTail}.)`
              : '';
          return `Casualty ${String(n)}${rem}`;
        }
        case 'learnAction': {
          const rem =
            effect.printedReminder === true
              ? ' (You may reveal a Lesson card you own from outside the game and put it into your hand, or discard a card to draw a card.)'
              : '';
          return `Learn.${rem}`;
        }
        case 'declareAttackersRestriction':
          return "Cast this spell only during the declare attackers step and only if you've been attacked this step.";
        case 'sacrificeCreatureCostDraw':
          return `As an additional cost to cast this spell, sacrifice a creature.\nDraw ${numberWord(n)} cards.`;
        case 'sacrificeCreatureCostMana':
          return "As an additional cost to cast this spell, sacrifice a creature.\nAdd an amount of {B} equal to the sacrificed creature's mana value.";
        case 'sacrificeCreatureCostDiscard':
          return "As an additional cost to cast this spell, sacrifice a creature.\nTarget player discards cards equal to the sacrificed creature's power.";
        case 'spreeRabbitTransform':
          return 'Until end of turn, target creature becomes a white Rabbit with base power and toughness 0/1.';
        case 'spreeExchangeControl': {
          const t = effect.exchangeType ?? 'creature';
          return `Exchange control of two target ${t}s.`;
        }
        case 'spreeDesertSearch':
          return 'Search your library for a basic land card or a Desert card, put it onto the battlefield, then shuffle.';
        case 'spreeLandElemental':
          return 'Create an X/X green Elemental creature token, where X is the number of lands you control.';
        case 'flagbearerRedirect':
          return 'While an opponent is choosing targets as part of casting a spell they control or activating an ability they control, that player must choose at least one Flagbearer on the battlefield if able.';
        case 'blitzKeyword': {
          const cost = effect.manaCode ?? '{1}{R}';
          const rem =
            effect.printedReminder === true
              ? ' (If you cast this spell for its blitz cost, it gains haste and "When this creature dies, draw a card." Sacrifice it at the beginning of the next end step.)'
              : '';
          return `Blitz ${cost}${rem}`;
        }
        case 'provokeTrigger': {
          const rem =
            effect.printedReminder === true
              ? ' (Whenever this creature attacks, you may have target creature defending player controls untap and block it if able.)'
              : '';
          return `Provoke${rem}`;
        }
        case 'warpKeyword': {
          const cost = effect.manaCode ?? '{1}{U}';
          const rem =
            effect.printedReminder === true
              ? ` (You may cast this card from your hand for its warp cost. Exile ${src} at the beginning of the next end step, then you may cast it from exile on a later turn.)`
              : '';
          return `Warp ${cost}${rem}`;
        }
        case 'tapAndStun': {
          const what =
            effect.targetIncludesArtifact === true ? 'target artifact or creature' : 'target creature';
          const who = effect.opponentOnly === true ? ' an opponent controls' : '';
          const cnt = n === 1 ? 'a stun counter' : `${numberWord(n)} stun counters`;
          const rem =
            effect.printedReminder === true
              ? ' (If a permanent with a stun counter would become untapped, remove one from it instead.)'
              : '';
          return `Tap ${what}${who} and put ${cnt} on it.${rem}`;
        }
        case 'escapeCounters': {
          const cnt = n === 1 ? 'a +1/+1 counter' : `${numberWord(n)} +1/+1 counters`;
          return `${capitalize(src)} escapes with ${cnt} on it.`;
        }
        case 'entersPrepared': {
          const rem =
            effect.printedReminder === true
              ? " (While it's prepared, you may cast a copy of its spell. Doing so unprepares it.)"
              : '';
          return `${capitalize(src)} enters prepared.${rem}`;
        }
        case 'becomesPrepared': {
          const rem =
            effect.printedReminder === true
              ? " (While it's prepared, you may cast a copy of its spell. Doing so unprepares it.)"
              : '';
          return `${capitalize(src)} becomes prepared.${rem}`;
        }
        case 'firebending': {
          const rem =
            effect.printedReminder === true
              ? ` (Whenever this creature attacks, add ${repeatRedMana(n)}. This mana lasts until end of combat.)`
              : '';
          return `Firebending ${String(n)}${rem}`;
        }
        case 'enlist': {
          const rem =
            effect.printedReminder === true
              ? " (As this creature attacks, you may tap a nonattacking creature you control without summoning sickness. When you do, add its power to this creature's until end of turn.)"
              : '';
          return `Enlist${rem}`;
        }
        case 'phasing': {
          const rem =
            effect.printedReminder === true
              ? " (This phases in or out before you untap during each of your untap steps. While it's phased out, it's treated as though it doesn't exist.)"
              : '';
          return `Phasing${rem}`;
        }
        case 'emerge': {
          const cost = effect.manaCode ?? '{5}{U}';
          const rem =
            effect.printedReminder === true
              ? " (You may cast this spell by sacrificing a creature and paying the emerge cost reduced by that creature's mana value.)"
              : '';
          return `Emerge ${cost}${rem}`;
        }
        case 'doctorsCompanion': {
          const rem =
            effect.printedReminder === true
              ? ' (You can have two commanders if the other is the Doctor.)'
              : '';
          return `Doctor's companion${rem}`;
        }
        case 'bestowXHydra': {
          const cost = effect.manaCode ?? '{X}{G}{G}';
          const rem =
            effect.printedReminder === true
              ? " (If you cast this card for its bestow cost, it's an Aura spell with enchant creature. It becomes a creature again if it's not attached.)"
              : '';
          return `Bestow ${cost}${rem}\nThis permanent enters with X +1/+1 counters on it.\nEnchanted creature gets +1/+1 for each +1/+1 counter on this Aura and has reach and trample.`;
        }
        case 'voidEndStepCounter':
          return `Void — At the beginning of your end step, if a nonland permanent left the battlefield this turn or a spell was warped this turn, put ${n === 1 ? 'a +1/+1 counter' : `${numberWord(n)} +1/+1 counters`} on ${src}.`;
        case 'voidEndStepFood':
          return 'Void — At the beginning of your end step, if a nonland permanent left the battlefield this turn or a spell was warped this turn, create a Food token.';
        case 'voidEndStepAttach':
          return 'Void — At the beginning of your end step, if a nonland permanent left the battlefield this turn or a spell was warped this turn, attach this Equipment to target creature you control.';
        case 'stationCharge': {
          if (effect.printedReminder !== true) return 'Station';
          const creatureTail =
            effect.threshold !== undefined
              ? ` It's an artifact creature at ${String(effect.threshold)}+.`
              : '';
          return `Station (Tap another creature you control: Put charge counters equal to its power on this Spacecraft. Station only as a sorcery.${creatureTail})`;
        }
        case 'spacecraftThresholdKeywords': {
          const kws = [effect.keyword1, effect.keyword2, effect.keyword3]
            .filter((k): k is z.infer<typeof GrantableKeywordSchema> => k !== undefined)
            .map(kwName);
          const list = kws.length > 0 ? capitalize(kws.join(', ')) : 'Flying';
          return `${String(th)}+ | ${list}`;
        }
        case 'spacecraftThresholdTeamPump': {
          const p = formatSigned(effect.powerDelta ?? 1);
          const t = formatSigned(effect.toughnessDelta ?? 1);
          const who =
            effect.otherCreaturesOnly === true ? 'Other creatures you control' : 'Creatures you control';
          return `${String(th)}+ | ${who} get ${p}/${t}.`;
        }
        case 'spacecraftThresholdChargeMana':
          return `${String(th)}+ | {T}: Add X mana of any one color, where X is the number of charge counters on ${src}.`;
        case 'spacecraftEtbDamageUpToOne':
          return `It deals ${String(n)} damage to up to one target creature.`;
        case 'spacecraftEtbMillReturn':
          return `Mill ${numberWord(n)} cards, then return a creature or Spacecraft card from your graveyard to your hand.`;
        case 'spacecraftEtbRevealLands':
          return `Reveal cards from the top of your library until you reveal ${numberWord(n)} land cards. Put those land cards onto the battlefield tapped and the rest on the bottom of your library in a random order.`;
        case 'spacecraftEtbExileTopPermanents':
          return `Exile the top ${numberWord(n)} cards of your library. Put all permanent cards exiled this way onto the battlefield.`;
        case 'craftTransform': {
          const mat = craftMaterialClause(effect.craftMaterial ?? 'creature', effect.sourceNoun);
          const cost = effect.manaCode ?? '{4}{B}';
          const rem =
            effect.printedReminder === true
              ? ` (${cost}, ${mat.clause}: Return this card transformed under its owner's control. Craft only as a sorcery.)`
              : '';
          return `Craft with ${mat.label} ${cost}${rem}`;
        }
      }
    },
  }),
] as const;
