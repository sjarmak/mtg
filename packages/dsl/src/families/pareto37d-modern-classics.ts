/**
 * Pareto 37D — Pure, universal, CR-faithful effect families unlocking 2012–2016
 * Modern Classics tournament staples across PT RTR 2012, PT BNG 2014, PT FRF 2015,
 * and GP LA 2016:
 *
 * 1. `pareto37dManaSpentAndStorm` — CR 702.44 (Sunburst), CR 701.7 / 608.2h (LKI
 *    counter-matched sweeps), CR 207.2c (Converge), CR 106.12 (color-spent
 *    conditional sweepers), CR 702.40 (Storm copy payloads), and CR 605.1a
 *    (any-color mana + card-draw cantrips):
 *    - Engineered Explosives, Pentad Prism, Etched Oracle, Ratchet Bomb / Powder Keg
 *    - Painful Truths (Converge draw + life loss)
 *    - Firespout (color-spent conditional creature sweepers)
 *    - Grapeshot, Empty the Warrens, Tendrils of Agony, Haze of Rage (Storm)
 *    - Chromatic Sphere (add any color mana + draw a card)
 *
 * 2. `pareto37dClassicRemovalAndBounce` — CR 701.7 / 701.20 / 120.3 / 201.2 / 400.7:
 *    - Destroy target land with nonbasic controller burn (Molten Rain)
 *    - Return all permanents of given types owned by target/each player to hand
 *      (Hurkyl's Recall, Rebuild, Retract)
 *    - Destroy all permanents of given types and gain life per permanent destroyed
 *      (Fracturing Gust, Fumigate)
 *    - Bounce target permanent and all other permanents with the same name
 *      (Echoing Truth)
 *    - Destroy the creature with the least power, can't be regenerated, plus
 *      zero-creature self-sacrifice check (Porphyry Nodes, Drop of Honey)
 *    - Simultaneous battlefield-to-graveyard-this-turn cohort reanimation
 *      (Second Sunrise, Faith's Reward)
 *
 * 3. `pareto37dClassicControlAndTutor` — CR 613.1b / 611.2b / 701.19 / 401.3 / 613.4b:
 *    - Gain control of target creature with power <= land-subtype count for as long
 *      as source remains tapped (Vedalken Shackles)
 *    - Search library for card matching filter & MV <= X/max onto battlefield or hand
 *      with optional self-sacrifice (Reshape, Whir of Invention, Sanctum of Ugin)
 *    - Put up to one card from your graveyard on the bottom of your library + draw
 *      (Conjurer's Bauble)
 *    - Copy entering creature's power/toughness until end of turn (Eldrazi Mimic)
 *
 * 4. `pareto37dClassicPermanentRules` — CR 305.2 / 613.4c / 613.1f / 614.1a / 503.1 / 701.5a:
 *    - Grant N additional land plays this turn (Azusa, Lost but Seeking)
 *    - Symmetric other-subtype tribal lord stat bonus + optional basic landwalk
 *      installed as CR 613 `whileOnBattlefield` continuous effects
 *      (Lord of Atlantis, Goblin King, Elvish Champion, Zombie Master, Lord of the Undead)
 *    - Exile opponent's dying nontoken creature and create a token (Kalitas, Traitor of Ghet)
 *    - Subtype-entering permanent destroys target artifact/enchantment (Harmonic Sliver)
 *    - Upkeep mana-or-sacrifice tax across active player's permanents of a card type
 *      (Kataki, War's Wage)
 *    - Counter the first spell or ability targeting this creature each turn
 *      (Kira, Great Glass-Spinner)
 */
import { z } from 'zod';
import { CardFilterSchema } from '../card-filter';
import { CounterKindSchema } from '../counters';
import { TargetSpecSchema } from '../targets';
import { numberWord } from '../text-util';
import { BasicLandTypeSchema, CardKindSchema, ColorSchema, SUBTYPE_PATTERN } from '../vocabulary';
import { defineEffectKind } from './family';

const noParams = () => [];

const MODERN_TARGETS = [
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
  'targetArtifactOrEnchantment',
  'targetCardInYourGraveyard',
] as const;

const PermanentTypeSchema = z.enum(['artifact', 'creature', 'enchantment', 'land', 'planeswalker']);

function formatCardTypeList(types: readonly z.infer<typeof PermanentTypeSchema>[]): string {
  const plural = types.map((t) => `${t}s`);
  if (plural.length <= 1) return plural[0] ?? 'permanents';
  if (plural.length === 2) return `${plural[0]!} and ${plural[1]!}`;
  return `${plural.slice(0, -1).join(', ')}, and ${plural[plural.length - 1]!}`;
}

function formatSigned(n: number): string {
  return n < 0 ? String(n) : `+${String(n)}`;
}

// ---------------------------------------------------------------------------
// 1. pareto37dManaSpentAndStorm
// ---------------------------------------------------------------------------

export const pareto37dManaSpentAndStormDeclaration = defineEffectKind({
  schema: z.strictObject({
    kind: z.literal('pareto37dManaSpentAndStorm'),
    mode: z.enum([
      'sunburstEnterCounters',
      'destroyMatchingEqualCounters',
      'convergeDrawLoseLife',
      'colorSpentConditionalDamage',
      'stormPayload',
      'addAnyColorManaAndDraw',
    ]),
    counter: CounterKindSchema.optional(),
    comparison: z.enum(['equal', 'atMost']).optional(),
    nonlandOnly: z.literal(true).optional(),
    amount: z.int().min(1).max(20).optional(),
    drawCount: z.int().min(1).max(10).optional(),
    loseLife: z.literal(true).optional(),
    colorA: ColorSchema.optional(),
    colorB: ColorSchema.optional(),
    filterA: z.enum(['withoutFlying', 'withFlying', 'allCreatures']).optional(),
    filterB: z.enum(['withoutFlying', 'withFlying', 'allCreatures']).optional(),
    stormAction: z
      .enum(['damageAnyTarget', 'createTokens', 'drainTargetPlayer', 'pumpCreaturesYouControl'])
      .optional(),
    tokenCount: z.int().min(1).max(10).optional(),
    tokenPower: z.int().min(0).max(20).optional(),
    tokenToughness: z.int().min(0).max(20).optional(),
    tokenColors: z.array(ColorSchema).max(5).optional(),
    tokenSubtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).min(1).max(3).optional(),
    tokenName: z.string().min(1).max(40).optional(),
    powerDelta: z.int().min(-10).max(10).optional(),
    toughnessDelta: z.int().min(-10).max(10).optional(),
    target: TargetSpecSchema.optional(),
  }),
  render(effect, ctx) {
    switch (effect.mode) {
      case 'sunburstEnterCounters':
        return `Sunburst (This permanent enters with a ${effect.counter ?? 'charge'} counter on it for each color of mana spent to cast it.)`;
      case 'destroyMatchingEqualCounters': {
        const cmp = effect.comparison === 'atMost' ? 'less than or equal to' : 'equal to';
        const nonland = effect.nonlandOnly ? 'nonland ' : '';
        return `Destroy each ${nonland}permanent with mana value ${cmp} the number of ${effect.counter ?? 'charge'} counters on this permanent.`;
      }
      case 'convergeDrawLoseLife':
        return effect.loseLife
          ? 'Converge — You draw X cards and lose X life, where X is the number of colors of mana spent to cast this spell.'
          : 'Converge — You draw X cards, where X is the number of colors of mana spent to cast this spell.';
      case 'colorSpentConditionalDamage': {
        const amt = effect.amount ?? 3;
        return `${ctx.cardName} deals ${String(amt)} damage to each creature without flying if {${effect.colorA ?? 'R'}} was spent to cast this spell and ${String(amt)} damage to each creature with flying if {${effect.colorB ?? 'G'}} was spent to cast this spell.`;
      }
      case 'stormPayload': {
        const stormReminder =
          'Storm (When you cast this spell, copy it for each spell cast before it this turn.)';
        switch (effect.stormAction) {
          case 'damageAnyTarget':
            return `${ctx.cardName} deals ${String(effect.amount ?? 1)} damage to ${effect.target ? ctx.who(effect.target) : 'any target'}. ${stormReminder}`;
          case 'createTokens': {
            const cnt = numberWord(effect.tokenCount ?? 2);
            const p = effect.tokenPower ?? 1;
            const t = effect.tokenToughness ?? 1;
            const sub = (effect.tokenSubtypes ?? ['Goblin']).join(' ');
            return `Create ${cnt} ${String(p)}/${String(t)} ${sub} creature tokens. ${stormReminder}`;
          }
          case 'drainTargetPlayer': {
            const amt = effect.amount ?? 2;
            return `${effect.target ? ctx.who(effect.target) : 'Target player'} loses ${String(amt)} life and you gain ${String(amt)} life. ${stormReminder}`;
          }
          case 'pumpCreaturesYouControl':
          default:
            return `Creatures you control get ${formatSigned(effect.powerDelta ?? 1)}/${formatSigned(effect.toughnessDelta ?? 0)} until end of turn. ${stormReminder}`;
        }
      }
      case 'addAnyColorManaAndDraw':
        return `Add ${numberWord(effect.amount ?? 1)} mana of any color. Draw ${numberWord(effect.drawCount ?? 1)} ${effect.drawCount === 1 || effect.drawCount === undefined ? 'card' : 'cards'}.`;
    }
  },
  rules: {
    generatableTargets: [],
    handAuthoredTargets: MODERN_TARGETS,
    checkParams: noParams,
  },
  capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
});

// ---------------------------------------------------------------------------
// 2. pareto37dClassicRemovalAndBounce
// ---------------------------------------------------------------------------

export const pareto37dClassicRemovalAndBounceDeclaration = defineEffectKind({
  schema: z.strictObject({
    kind: z.literal('pareto37dClassicRemovalAndBounce'),
    mode: z.enum([
      'destroyLandNonbasicBurn',
      'returnOwnedTypesToHand',
      'destroyTypesAndGainLifePer',
      'bounceTargetAndSameName',
      'destroyLeastPowerCreature',
      'sacrificeSelfIfNoCreatures',
      'returnBattlefieldToGraveyardCohort',
    ]),
    amount: z.int().min(1).max(20).optional(),
    lifePerDestroyed: z.int().min(1).max(10).optional(),
    cardTypes: z.array(PermanentTypeSchema).min(1).max(5).optional(),
    ownerScope: z.enum(['targetPlayer', 'eachPlayer', 'controller']).optional(),
    cannotBeRegenerated: z.literal(true).optional(),
    target: TargetSpecSchema.optional(),
  }),
  render(effect, ctx) {
    switch (effect.mode) {
      case 'destroyLandNonbasicBurn':
        return `Destroy ${effect.target ? ctx.who(effect.target) : 'target land'}. If that land was nonbasic, ${ctx.cardName} deals ${String(effect.amount ?? 2)} damage to the land's controller.`;
      case 'returnOwnedTypesToHand': {
        const kinds = formatCardTypeList(effect.cardTypes ?? ['artifact']);
        if (effect.ownerScope === 'eachPlayer') {
          return `Return all ${kinds} to their owners' hands.`;
        }
        if (effect.ownerScope === 'controller') {
          return `Return all ${kinds} you own to your hand.`;
        }
        return `Return all ${kinds} ${effect.target ? ctx.who(effect.target) : 'target player'} owns to their hand.`;
      }
      case 'destroyTypesAndGainLifePer': {
        const kinds = formatCardTypeList(effect.cardTypes ?? ['artifact', 'enchantment']);
        const life = effect.lifePerDestroyed ?? 2;
        return `Destroy all ${kinds}. You gain ${String(life)} life for each permanent destroyed this way.`;
      }
      case 'bounceTargetAndSameName':
        return `Return ${effect.target ? ctx.who(effect.target) : 'target nonland permanent'} and all other permanents with the same name as that permanent to their owners' hands.`;
      case 'destroyLeastPowerCreature':
        return `Destroy the creature with the least power.${effect.cannotBeRegenerated ? " It can't be regenerated." : ''} If two or more creatures are tied for least power, you choose one of them.`;
      case 'sacrificeSelfIfNoCreatures':
        return 'If there are no creatures on the battlefield, sacrifice this permanent.';
      case 'returnBattlefieldToGraveyardCohort': {
        const kinds =
          effect.cardTypes !== undefined ? `${effect.cardTypes.join(', ')} cards` : 'permanent cards';
        return effect.ownerScope === 'eachPlayer'
          ? `Each player returns to the battlefield all ${kinds} in their graveyard that were put there from the battlefield this turn.`
          : `Return to the battlefield all ${kinds} in your graveyard that were put there from the battlefield this turn.`;
      }
    }
  },
  rules: {
    generatableTargets: [],
    handAuthoredTargets: MODERN_TARGETS,
    checkParams: noParams,
  },
  capability: { harmfulness: 'harmful', targetScoring: 'zero' },
});

// ---------------------------------------------------------------------------
// 3. pareto37dClassicControlAndTutor
// ---------------------------------------------------------------------------

export const pareto37dClassicControlAndTutorDeclaration = defineEffectKind({
  schema: z.strictObject({
    kind: z.literal('pareto37dClassicControlAndTutor'),
    mode: z.enum([
      'stealCreaturePowerAtMostLandSubtypeWhileTapped',
      'searchLibraryManaValueFilter',
      'putUpToOneGraveyardCardOnBottomAndDraw',
      'copyEnteringCreaturePtUntilEot',
    ]),
    landSubtype: BasicLandTypeSchema.optional(),
    searchFilter: CardFilterSchema.optional(),
    colorlessOnly: z.literal(true).optional(),
    maxManaValue: z.int().min(0).max(20).optional(),
    useX: z.literal(true).optional(),
    destination: z.enum(['battlefield', 'hand']).optional(),
    tapped: z.literal(true).optional(),
    sacrificeSelfFirst: z.literal(true).optional(),
    drawCount: z.int().min(1).max(10).optional(),
    target: TargetSpecSchema.optional(),
  }),
  render(effect, ctx) {
    switch (effect.mode) {
      case 'stealCreaturePowerAtMostLandSubtypeWhileTapped': {
        const land = effect.landSubtype ?? 'Island';
        return `Gain control of ${effect.target ? ctx.who(effect.target) : 'target creature'} with power less than or equal to the number of ${land}s you control for as long as this permanent remains tapped.`;
      }
      case 'searchLibraryManaValueFilter': {
        const sac = effect.sacrificeSelfFirst ? 'You may sacrifice this permanent. If you do, s' : 'S';
        const filterText = effect.searchFilter ? ctx.cardFilterPhrase(effect.searchFilter) : 'card';
        const colorless = effect.colorlessOnly ? 'colorless ' : '';
        const mvText = effect.useX
          ? ' with mana value X or less'
          : effect.maxManaValue !== undefined
            ? ` with mana value ${String(effect.maxManaValue)} or less`
            : '';
        const dest =
          effect.destination === 'hand'
            ? 'reveal it, put it into your hand'
            : `put it onto the battlefield${effect.tapped ? ' tapped' : ''}`;
        return `${sac}earch your library for a ${colorless}${filterText}${mvText}, ${dest}, then shuffle.`;
      }
      case 'putUpToOneGraveyardCardOnBottomAndDraw': {
        const draw = effect.drawCount ?? 1;
        return `Put up to one card from your graveyard on the bottom of your library. Draw ${numberWord(draw)} ${draw === 1 ? 'card' : 'cards'}.`;
      }
      case 'copyEnteringCreaturePtUntilEot':
        return "You may have this creature's base power and toughness become equal to that creature's power and toughness until end of turn.";
    }
  },
  rules: {
    generatableTargets: [],
    handAuthoredTargets: MODERN_TARGETS,
    checkParams: noParams,
  },
  capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
});

// ---------------------------------------------------------------------------
// 4. pareto37dClassicPermanentRules
// ---------------------------------------------------------------------------

export const pareto37dClassicPermanentRulesDeclaration = defineEffectKind({
  schema: z.strictObject({
    kind: z.literal('pareto37dClassicPermanentRules'),
    mode: z.enum([
      'grantExtraLandPlaysThisTurn',
      'installSymmetricTribalLord',
      'exileOpponentDeathCreateToken',
      'subtypeEntersDestroyTarget',
      'upkeepPermanentTypeTax',
      'counterFirstTargetEachTurn',
    ]),
    count: z.int().min(1).max(10).optional(),
    subtype: z.string().regex(SUBTYPE_PATTERN).optional(),
    powerDelta: z.int().min(-10).max(10).optional(),
    toughnessDelta: z.int().min(-10).max(10).optional(),
    landwalk: BasicLandTypeSchema.optional(),
    tokenPower: z.int().min(0).max(20).optional(),
    tokenToughness: z.int().min(0).max(20).optional(),
    tokenColors: z.array(ColorSchema).max(5).optional(),
    tokenSubtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).min(1).max(3).optional(),
    tokenName: z.string().min(1).max(40).optional(),
    taxCardType: CardKindSchema.optional(),
    taxGenericMana: z.int().min(1).max(10).optional(),
    destroyCardTypes: z.array(PermanentTypeSchema).min(1).max(4).optional(),
    target: TargetSpecSchema.optional(),
  }),
  render(effect, ctx) {
    switch (effect.mode) {
      case 'grantExtraLandPlaysThisTurn': {
        const n = effect.count ?? 2;
        return `You may play ${numberWord(n)} additional ${n === 1 ? 'land' : 'lands'} this turn.`;
      }
      case 'installSymmetricTribalLord': {
        const sub = effect.subtype ?? 'Merfolk';
        const parts: string[] = [];
        if ((effect.powerDelta ?? 0) !== 0 || (effect.toughnessDelta ?? 0) !== 0) {
          parts.push(
            `get ${formatSigned(effect.powerDelta ?? 1)}/${formatSigned(effect.toughnessDelta ?? 1)}`,
          );
        }
        if (effect.landwalk !== undefined) {
          parts.push(`have ${effect.landwalk.toLowerCase()}walk`);
        }
        return `Other ${sub} creatures ${parts.join(' and ')}.`;
      }
      case 'exileOpponentDeathCreateToken': {
        const p = effect.tokenPower ?? 2;
        const t = effect.tokenToughness ?? 2;
        const sub = (effect.tokenSubtypes ?? ['Zombie']).join(' ');
        return `Exile that card and create a ${String(p)}/${String(t)} ${sub} creature token.`;
      }
      case 'subtypeEntersDestroyTarget': {
        const kinds = formatCardTypeList(effect.destroyCardTypes ?? ['artifact', 'enchantment']);
        return `Destroy ${effect.target ? ctx.who(effect.target) : `target ${kinds}`}.`;
      }
      case 'upkeepPermanentTypeTax': {
        const kind = effect.taxCardType ?? 'artifact';
        const mana = effect.taxGenericMana ?? 1;
        return `Each ${kind} the active player controls is sacrificed unless that player pays {${String(mana)}}.`;
      }
      case 'counterFirstTargetEachTurn':
        return 'Counter the first spell or ability that targets this creature each turn.';
    }
  },
  rules: {
    generatableTargets: [],
    handAuthoredTargets: MODERN_TARGETS,
    checkParams: noParams,
  },
  capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
});

export const pareto37dModernClassicsFamily = [
  pareto37dManaSpentAndStormDeclaration,
  pareto37dClassicRemovalAndBounceDeclaration,
  pareto37dClassicControlAndTutorDeclaration,
  pareto37dClassicPermanentRulesDeclaration,
] as const;
