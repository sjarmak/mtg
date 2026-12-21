/**
 * General CR-faithful DSL effect family for Wave 4 Commander Precon mechanics
 * (`draconic-domination` — The Ur-Dragon & `dance-of-the-elements` — Ashling, the Limitless):
 * - Draw cards equal to the number of attacking Dragons in the batch, then may put a permanent card from hand onto the battlefield (The Ur-Dragon)
 * - Add X mana in any combination of colors for removed storage counters, restricted to a subtype's spells/abilities (Crucible of the Spirit Dragon)
 * - If cast from hand and N+ other creatures are on the battlefield, destroy all other creatures (Deathbringer Regent)
 * - Look at top card of library; if creature card of chosen type, may reveal and put into hand (Herald's Horn)
 * - Until EOT, source becomes a copy of target creature you control of chosen type, except artifact in addition (Mirror of the Forebears)
 * - Draw an additional card, then discard a card (Monastery Siege — Khans)
 * - If you revealed a subtype card or controlled a permanent of that subtype as you cast this spell, draw N cards (Orator of Ojutai)
 * - Put a +1/+1 counter on source for each of triggering spell's colors (Ramos, Dragon Engine)
 * - Add {W}{W}{U}{U}{B}{B}{R}{R}{G}{G} (Ramos, Dragon Engine)
 * - Draw a card, then discard a card; source gets +X/+0 until EOT where X is discarded card's mana value (Spellbound Dragon)
 * - If source attacked this turn, triggering spell gains rebound (Taigam, Ojutai Master)
 * - Create a token copy of sacrificed permanent with haste until EOT; sacrifice at next end step unless you pay {W}{U}{B}{R}{G} (Ashling, the Limitless)
 * - Destroy all artifacts and enchantments; put a +1/+1 counter on source for each destroyed (Bane of Progress)
 * - Vivid — Create 5/5 red and green Elemental tokens equal to colors among controlled permanents, then gain life equal to controlled creatures (Elemental Spectacle)
 * - Deal N damage divided as you choose among any number of target creatures and/or planeswalkers (Fury)
 * - Add {W}{U}{B}{R}{G}; can't be spent to pay generic mana costs (Jegantha, the Wellspring)
 * - If you control N or more lands, draw a card (Omnath, Locus of the Roil)
 * - Exile target creature; its controller manifests the top card of their library (Reality Shift)
 * - Triggering creature's controller may draw a card if its power is greater than each other creature's power (Selvala, Heart of the Wilds)
 * - Add X mana in any combination of colors, where X is greatest power among creatures you control (Selvala, Heart of the Wilds)
 * - Target creature gains flying and "Whenever this creature deals combat damage to a player, draw that many cards" until EOT (Subterfuge)
 */
import { z } from 'zod';
import { TargetSpecSchema } from '../targets';
import { numberWord } from '../text-util';
import { COLOR_WORDS, ColorSchema, SUBTYPE_PATTERN } from '../vocabulary';
import { defineEffectKind } from './family';

const noParams = () => [];

const WAVE4_HAND_TARGETS = [
  'noTarget',
  'targetCreature',
  'targetCreatureYouControl',
  'targetPermanent',
] as const;

function shortCardName(cardName: string): string {
  return cardName.includes(',') ? cardName.slice(0, cardName.indexOf(',')) : cardName;
}

function joinColors(colors: readonly z.infer<typeof ColorSchema>[]): string {
  const words = colors.map((c) => COLOR_WORDS[c]);
  if (words.length <= 1) return words[0] ?? 'colorless';
  if (words.length === 2) return `${words[0]} and ${words[1]}`;
  return `${words.slice(0, -1).join(', ')}, and ${words[words.length - 1]}`;
}

export const pareto43bCommanderWave4Family = [
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto43bCommanderWave4Action'),
      mode: z.enum([
        'drawForAttackingBatchThenMayPutPermanentFromHand',
        'addRemovedCountersManaForSubtype',
        'ifCastFromHandAndOtherCreaturesDestroyAllOtherCreatures',
        'lookTopPutInHandIfChosenTypeCreature',
        'selfBecomesCopyOfTargetControlledChosenTypeUntilEotExceptArtifact',
        'drawAdditionalThenDiscard',
        'ifRevealedOrControlledSubtypeAsCastDraw',
        'putPlusOneCountersForTriggeringSpellColors',
        'addTwoOfEachColor',
        'drawDiscardPumpSelfByDiscardedMv',
        'ifSourceAttackedThisTurnTriggeringSpellGainsRebound',
        'createTokenCopyOfSacrificedWithHasteSacrificeAtEndStepUnlessWubrg',
        'destroyAllArtifactsAndEnchantmentsPutCountersOnSelf',
        'vividCreateTokensThenGainLifePerCreature',
        'dealDividedDamageAmongCreaturesAndPlaneswalkers',
        'addWubrgNoGeneric',
        'drawIfControlAtLeastLands',
        'exileTargetCreatureItsControllerManifestsTop',
        'enteringCreatureControllerMayDrawIfGreatestPower',
        'addManaEqualGreatestControlledPower',
        'grantFlyingAndCombatDamageDrawThatManyUntilEot',
      ]),
      target: TargetSpecSchema,
      count: z.int().min(1).max(20).optional(),
      subtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      tokenPower: z.int().min(0).max(20).optional(),
      tokenToughness: z.int().min(0).max(20).optional(),
      tokenColors: z.array(ColorSchema).min(1).max(5).optional(),
      tokenSubtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).min(1).max(3).optional(),
    }),
    render: (effect, ctx) => {
      switch (effect.mode) {
        case 'drawForAttackingBatchThenMayPutPermanentFromHand':
          return 'Draw that many cards, then you may put a permanent card from your hand onto the battlefield.';
        case 'addRemovedCountersManaForSubtype': {
          const sub = effect.subtype ?? 'Dragon';
          return `Add X mana in any combination of colors. Spend this mana only to cast ${sub} spells or activate abilities of ${sub}s.`;
        }
        case 'ifCastFromHandAndOtherCreaturesDestroyAllOtherCreatures': {
          const n = effect.count ?? 5;
          return `If you cast it from your hand and there are ${numberWord(n)} or more other creatures on the battlefield, destroy all other creatures.`;
        }
        case 'lookTopPutInHandIfChosenTypeCreature':
          return "Look at the top card of your library. If it's a creature card of the chosen type, you may reveal it and put it into your hand.";
        case 'selfBecomesCopyOfTargetControlledChosenTypeUntilEotExceptArtifact':
          return "Until end of turn, this artifact becomes a copy of target creature you control of the chosen type, except it's an artifact in addition to its other types.";
        case 'drawAdditionalThenDiscard':
          return 'Draw an additional card, then discard a card.';
        case 'ifRevealedOrControlledSubtypeAsCastDraw': {
          const sub = effect.subtype ?? 'Dragon';
          const n = effect.count ?? 1;
          const cards = n === 1 ? 'a card' : `${numberWord(n)} cards`;
          return `If you revealed a ${sub} card or controlled a ${sub} as you cast this spell, draw ${cards}.`;
        }
        case 'putPlusOneCountersForTriggeringSpellColors': {
          const actor = shortCardName(ctx.cardName);
          return `Put a +1/+1 counter on ${actor} for each of that spell's colors.`;
        }
        case 'addTwoOfEachColor':
          return 'Add {W}{W}{U}{U}{B}{B}{R}{R}{G}{G}.';
        case 'drawDiscardPumpSelfByDiscardedMv':
          return "Draw a card, then discard a card. This creature gets +X/+0 until end of turn, where X is the discarded card's mana value.";
        case 'ifSourceAttackedThisTurnTriggeringSpellGainsRebound': {
          const actor = shortCardName(ctx.cardName);
          return `If ${actor} attacked this turn, that spell gains rebound. (Exile the spell as it resolves. At the beginning of your next upkeep, you may cast that card from exile without paying its mana cost.)`;
        }
        case 'createTokenCopyOfSacrificedWithHasteSacrificeAtEndStepUnlessWubrg':
          return "Create a token that's a copy of it. The token gains haste until end of turn. At the beginning of your next end step, sacrifice it unless you pay {W}{U}{B}{R}{G}.";
        case 'destroyAllArtifactsAndEnchantmentsPutCountersOnSelf':
          return 'Destroy all artifacts and enchantments. Put a +1/+1 counter on this creature for each permanent destroyed this way.';
        case 'vividCreateTokensThenGainLifePerCreature': {
          const p = effect.tokenPower ?? 5;
          const t = effect.tokenToughness ?? 5;
          const colors = joinColors(effect.tokenColors ?? ['R', 'G']);
          const subs = (effect.tokenSubtypes ?? ['Elemental']).join(' ');
          return `Vivid — Create a number of ${String(p)}/${String(t)} ${colors} ${subs} creature tokens equal to the number of colors among permanents you control. Then you gain life equal to the number of creatures you control.`;
        }
        case 'dealDividedDamageAmongCreaturesAndPlaneswalkers': {
          const n = effect.count ?? 4;
          return `It deals ${String(n)} damage divided as you choose among any number of target creatures and/or planeswalkers.`;
        }
        case 'addWubrgNoGeneric':
          return "Add {W}{U}{B}{R}{G}. This mana can't be spent to pay generic mana costs.";
        case 'drawIfControlAtLeastLands': {
          const n = effect.count ?? 8;
          return `If you control ${numberWord(n)} or more lands, draw a card.`;
        }
        case 'exileTargetCreatureItsControllerManifestsTop':
          return "Exile target creature. Its controller manifests the top card of their library. (That player puts the top card of their library onto the battlefield face down as a 2/2 creature. If it's a creature card, it can be turned face up any time for its mana cost.)";
        case 'enteringCreatureControllerMayDrawIfGreatestPower':
          return "Its controller may draw a card if its power is greater than each other creature's power.";
        case 'addManaEqualGreatestControlledPower':
          return 'Add X mana in any combination of colors, where X is the greatest power among creatures you control.';
        case 'grantFlyingAndCombatDamageDrawThatManyUntilEot':
          return 'Target creature gains flying and "Whenever this creature deals combat damage to a player, draw that many cards" until end of turn.';
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: WAVE4_HAND_TARGETS,
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
    listings: { targetCount: true },
  }),
] as const;
