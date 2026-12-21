/**
 * General CR-faithful DSL effect family for Wave 5 Commander Precon mechanics
 * (`eldrazi-unbound` — Zhulodok, Void Gorger & `vampiric-bloodlust` — Edgar Markov):
 * - Defending player exiles N permanents they control (Bane of Bala Ged)
 * - For each opponent, exile up to one target permanent with even mana value; Adamant colorless returns odd-MV permanent from graveyard (Desecrate Reality)
 * - Sacrifice self and create 1/1 colorless Construct artifact creature tokens equal to its power (Myriad Construct)
 * - Exile the top card of your library (Mystic Forge)
 * - Target opponent exiles top N cards of library, then put any number of land cards they own from exile onto the battlefield (Oblivion Sower)
 * - May put a +1/+1 counter on source (Omarthis, Ghostfire Initiate)
 * - Manifest cards from top of library equal to counters on source (Omarthis, Ghostfire Initiate)
 * - Until EOT, source gains trample and gets +X/+X where X is triggering spell's mana value (Skittering Cicada)
 * - Exile top card face down, create a 2/2 colorless Spirit token, return exiled card to hand when token leaves (Ugin, the Ineffable)
 * - Destroy target permanent that's one or more colors (Ugin, the Ineffable)
 * - Gain control of target creature; it becomes a subtype in addition to its other types (Captivating Vampire)
 * - Goad all creatures you don't control (Disrupt Decorum)
 * - Destroy all creatures with power greater than target creature's power (Fell the Mighty)
 * - Damaged player exiles a card from hand face down linked to source (Kheru Mind-Eater)
 * - Put a divinity counter on target creature you control of the chosen type (Kindred Boon)
 * - Put a bounty counter on target opponent's creature and grant death draw/life-gain trigger while it has a bounty counter (Mathas, Fiend Seeker)
 * - Each opponent draws a card and gains N life (Mathas, Fiend Seeker granted trigger)
 * - Gain control of target creature and replace one creature type in its text with a subtype (New Blood)
 * - Exile triggering dying creature card and put a +1/+1 counter on each controlled permanent of subtype (Patron of the Vein)
 * - Draw X cards and lose X life (Skeletal Scrying)
 * - Until next turn life total can't change, protection from everything, phase out controlled permanents, exile self (Teferi's Protection)
 * - Source deals damage equal to its power to target creature and vice versa (Vein Drinker)
 */
import { z } from 'zod';
import { TargetSpecSchema } from '../targets';
import { numberWord } from '../text-util';
import { SUBTYPE_PATTERN } from '../vocabulary';
import { defineEffectKind } from './family';

const noParams = () => [];

const WAVE5_HAND_TARGETS = [
  'noTarget',
  'targetCreature',
  'targetCreatureYouControl',
  'targetCreatureOpponentControls',
  'targetPermanent',
  'targetPermanentOpponentControls',
  'targetOpponent',
] as const;

function shortCardName(cardName: string): string {
  return cardName.includes(',') ? cardName.slice(0, cardName.indexOf(',')) : cardName;
}

export const pareto44cCommanderWave5Family = [
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto44cCommanderWave5Action'),
      mode: z.enum([
        'defendingPlayerExilesControlledPermanents',
        'desecrateRealityExileAndAdamant',
        'sacrificeSelfAndCreateConstructTokensEqualToPower',
        'exileTopCardOfLibrary',
        'targetOpponentExilesTopAndPutAnyOwnedLandsFromExile',
        'mayPutPlusOneCounterOnSelf',
        'manifestEqualToCountersOnSelf',
        'selfGainsTrampleAndPumpByTriggeringSpellMvUntilEot',
        'uginExileTopFaceDownCreateSpiritLinkedToHand',
        'destroyTargetColoredPermanent',
        'gainControlAndBecomesSubtypeInAddition',
        'goadAllCreaturesYouDontControl',
        'destroyAllCreaturesWithPowerGreaterThanTarget',
        'damagedPlayerExilesCardFromHandFaceDownLinked',
        'putDivinityCounterOnTargetControlledChosenType',
        'putBountyCounterAndGrantDeathDrawGainLife',
        'eachOpponentDrawsAndGainsLife',
        'gainControlAndReplaceOneCreatureTypeWithSubtype',
        'exileTriggeringCardAndPutCountersOnControlledSubtype',
        'drawXCardsAndLoseXLife',
        'teferisProtection',
        'fightEachOtherByPower',
      ]),
      target: TargetSpecSchema,
      count: z.int().min(1).max(20).optional(),
      subtype: z.string().regex(SUBTYPE_PATTERN).optional(),
    }),
    render: (effect, ctx) => {
      switch (effect.mode) {
        case 'defendingPlayerExilesControlledPermanents': {
          const n = effect.count ?? 2;
          const noun = n === 1 ? 'a permanent' : `${numberWord(n)} permanents`;
          return `Defending player exiles ${noun} they control.`;
        }
        case 'desecrateRealityExileAndAdamant':
          return 'For each opponent, exile up to one target permanent that player controls with an even mana value. (Zero is even.)\nAdamant — If at least three colorless mana was spent to cast this spell, return a permanent card with an odd mana value from your graveyard to the battlefield.';
        case 'sacrificeSelfAndCreateConstructTokensEqualToPower':
          return 'Sacrifice it and create a number of 1/1 colorless Construct artifact creature tokens equal to its power.';
        case 'exileTopCardOfLibrary':
          return 'Exile the top card of your library.';
        case 'targetOpponentExilesTopAndPutAnyOwnedLandsFromExile': {
          const n = effect.count ?? 4;
          const cards = n === 1 ? 'top card' : `top ${numberWord(n)} cards`;
          return `Target opponent exiles the ${cards} of their library, then you may put any number of land cards that player owns from exile onto the battlefield under your control.`;
        }
        case 'mayPutPlusOneCounterOnSelf': {
          const actor = shortCardName(ctx.cardName);
          return `You may put a +1/+1 counter on ${actor}.`;
        }
        case 'manifestEqualToCountersOnSelf':
          return 'Manifest a number of cards from the top of your library equal to the number of counters on it.';
        case 'selfGainsTrampleAndPumpByTriggeringSpellMvUntilEot':
          return "Until end of turn, this creature gains trample and gets +X/+X, where X is that spell's mana value.";
        case 'uginExileTopFaceDownCreateSpiritLinkedToHand':
          return 'Exile the top card of your library face down and look at it. Create a 2/2 colorless Spirit creature token. When that token leaves the battlefield, put the exiled card into your hand.';
        case 'destroyTargetColoredPermanent':
          return "Destroy target permanent that's one or more colors.";
        case 'gainControlAndBecomesSubtypeInAddition': {
          const sub = effect.subtype ?? 'Vampire';
          return `Gain control of target creature. It becomes a ${sub} in addition to its other types.`;
        }
        case 'goadAllCreaturesYouDontControl':
          return "Goad all creatures you don't control. (Until your next turn, those creatures attack each combat if able and attack a player other than you if able.)";
        case 'destroyAllCreaturesWithPowerGreaterThanTarget':
          return "Destroy all creatures with power greater than target creature's power.";
        case 'damagedPlayerExilesCardFromHandFaceDownLinked':
          return 'That player exiles a card from their hand face down.';
        case 'putDivinityCounterOnTargetControlledChosenType':
          return 'Put a divinity counter on target creature you control of the chosen type.';
        case 'putBountyCounterAndGrantDeathDrawGainLife': {
          const life = effect.count ?? 2;
          return `Put a bounty counter on target creature an opponent controls. For as long as that creature has a bounty counter on it, it has "When this creature dies, each opponent draws a card and gains ${String(life)} life."`;
        }
        case 'eachOpponentDrawsAndGainsLife': {
          const life = effect.count ?? 2;
          return `Each opponent draws a card and gains ${String(life)} life.`;
        }
        case 'gainControlAndReplaceOneCreatureTypeWithSubtype': {
          const sub = effect.subtype ?? 'Vampire';
          return `Gain control of target creature. Change the text of that creature by replacing all instances of one creature type with ${sub}.`;
        }
        case 'exileTriggeringCardAndPutCountersOnControlledSubtype': {
          const sub = effect.subtype ?? 'Vampire';
          return `Exile it and put a +1/+1 counter on each ${sub} you control.`;
        }
        case 'drawXCardsAndLoseXLife':
          return 'You draw X cards and you lose X life.';
        case 'teferisProtection':
          return `Until your next turn, your life total can't change and you gain protection from everything. All permanents you control phase out. (While they're phased out, they're treated as though they don't exist. They phase in before you untap during your untap step.)\nExile ${ctx.cardName}.`;
        case 'fightEachOtherByPower':
          return 'This creature deals damage equal to its power to target creature. That creature deals damage equal to its power to this creature.';
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: WAVE5_HAND_TARGETS,
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
    listings: { targetCount: true },
  }),
] as const;
