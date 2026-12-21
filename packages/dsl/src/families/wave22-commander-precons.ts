/**
 * General CR-faithful DSL effect family for Wave 22 Commander precon mechanics
 * (Undead Unleashed — Wilhelt, the Rotcleaver & Veloci-ramp-tor — Pantlaza, Sun-Favored):
 * - Target player creates X tokens, then up to one target creature gets -1/-1 until EOT per controlled subtype (Dark Salvation)
 * - Sacrifice X of subtype, then reveal top until that many subtype creature cards to battlefield, rest random bottom (Empty the Laboratory)
 * - For each player, choose a creature card in their graveyard and put it onto the battlefield under your control with decayed (Ghouls' Night Out)
 * - Choose a card at random exiled with source and put it into its owner's hand (Gorex, the Tombshell)
 * - Exile sacrificed triggering creature; if it was a token, put a +1/+1 counter on source (Prowling Geistcatcher)
 * - Return each card exiled with source to the battlefield under your control (Prowling Geistcatcher)
 * - Each player mills N cards; may exile a creature card from among them and become a copy except this ability (Shadow Kin)
 * - Self fights up to one target creature you don't control (Apex Altisaur)
 * - For each opponent, exile up to one target nonland permanent that player controls until source leaves (Bronzebeak Foragers)
 * - Put target card with mana value X exiled with source into its owner's graveyard and gain X life (Bronzebeak Foragers)
 * - Discover X, where X is source's toughness (Dinosaur Egg)
 * - Draw a card for each other controlled permanent of subtype (Earthshaker Dreadmaw)
 * - The next spell of the chosen creature type you cast this turn can be cast as though it had flash (Progenitor's Icon)
 * - Self gets +P/+T until end of turn for each land you control (Rampaging Brontodon)
 */
import { z } from 'zod';
import { TargetSpecSchema } from '../targets';
import { numberWord } from '../text-util';
import { COLOR_WORDS, ColorSchema, SUBTYPE_PATTERN } from '../vocabulary';
import { defineEffectKind } from './family';

function formatSigned(n: number): string {
  return n < 0 ? String(n) : `+${String(n)}`;
}

const noParams = () => [];

const WAVE22_HAND_TARGETS = [
  'noTarget',
  'targetPlayer',
  'targetCreature',
  'targetCreatureYouDontControl',
  'targetNonlandPermanentOpponentControls',
  'targetExiledCardWithSource',
] as const;

export const wave22CommanderPreconsFamily = [
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('wave22CommanderAction'),
      mode: z.enum([
        'targetPlayerCreateTokens',
        'pumpCreaturePerReferencedPlayerSubtype',
        'sacrificeSubtypeRevealSubtypeCreatures',
        'forEachPlayerChooseGraveyardCreaturePutUnderYourControlWithDecayed',
        'putRandomLinkedExileCardIntoOwnersHand',
        'exileSacrificedTriggeringCreatureOrPutCounterIfToken',
        'returnLinkedExiledCardsToBattlefieldUnderYourControl',
        'eachPlayerMillsMayExileCreatureBecomeCopyExceptSelfAbility',
        'selfFightsUpToOneTargetCreatureYouDontControl',
        'forEachOpponentExileUpToOneNonlandUntilSourceLeaves',
        'putExiledWithSourceMvXIntoGraveyardAndGainLife',
        'mayDiscoverSelfToughness',
        'drawPerOtherControlledSubtype',
        'nextSpellOfChosenTypeFlashThisTurn',
        'pumpSelfPerControlledLand',
      ]),
      target: TargetSpecSchema,
      count: z.int().min(1).max(20).optional(),
      powerDelta: z.int().min(-20).max(20).optional(),
      toughnessDelta: z.int().min(-20).max(20).optional(),
      subtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      tokenPower: z.int().min(0).max(20).optional(),
      tokenToughness: z.int().min(0).max(20).optional(),
      tokenColor: ColorSchema.optional(),
      tokenSubtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).min(1).max(3).optional(),
    }),
    render: (effect, ctx) => {
      switch (effect.mode) {
        case 'targetPlayerCreateTokens': {
          const p = effect.tokenPower ?? 2;
          const t = effect.tokenToughness ?? 2;
          const color = COLOR_WORDS[effect.tokenColor ?? 'B'];
          const subtypes = (effect.tokenSubtypes ?? ['Zombie']).join(' ');
          return `Target player creates X ${String(p)}/${String(t)} ${color} ${subtypes} creature tokens.`;
        }
        case 'pumpCreaturePerReferencedPlayerSubtype': {
          const pd = formatSigned(effect.powerDelta ?? -1);
          const td = formatSigned(effect.toughnessDelta ?? -1);
          const sub = effect.subtype ?? 'Zombie';
          return `Up to one target creature gets ${pd}/${td} until end of turn for each ${sub} that player controls.`;
        }
        case 'sacrificeSubtypeRevealSubtypeCreatures': {
          const sub = effect.subtype ?? 'Zombie';
          return `Sacrifice X ${sub}s, then reveal cards from the top of your library until you reveal a number of ${sub} creature cards equal to the number of ${sub}s sacrificed this way. Put those cards onto the battlefield and the rest on the bottom of your library in a random order.`;
        }
        case 'forEachPlayerChooseGraveyardCreaturePutUnderYourControlWithDecayed':
          return "For each player, choose a creature card in that player's graveyard. Put those cards onto the battlefield under your control. They're black Zombies in addition to their other colors and types and they gain decayed. (A creature with decayed can't block. When it attacks, sacrifice it at end of combat.)";
        case 'putRandomLinkedExileCardIntoOwnersHand': {
          const shortName = ctx.cardName.includes(',')
            ? ctx.cardName.slice(0, ctx.cardName.indexOf(','))
            : ctx.cardName;
          return `Choose a card at random exiled with ${shortName} and put that card into its owner's hand.`;
        }
        case 'exileSacrificedTriggeringCreatureOrPutCounterIfToken':
          return 'Exile it. If that creature was a token, put a +1/+1 counter on this creature.';
        case 'returnLinkedExiledCardsToBattlefieldUnderYourControl':
          return 'Return each card exiled with it to the battlefield under your control.';
        case 'eachPlayerMillsMayExileCreatureBecomeCopyExceptSelfAbility': {
          const n = effect.count ?? 3;
          const countWord = numberWord(n);
          return `Each player mills ${countWord} cards. You may exile a creature card from among the cards milled this way. If you do, this creature becomes a copy of that card, except it has this ability.`;
        }
        case 'selfFightsUpToOneTargetCreatureYouDontControl':
          return "It fights up to one target creature you don't control.";
        case 'forEachOpponentExileUpToOneNonlandUntilSourceLeaves':
          return 'For each opponent, exile up to one target nonland permanent that player controls until this creature leaves the battlefield.';
        case 'putExiledWithSourceMvXIntoGraveyardAndGainLife':
          return "Put target card with mana value X exiled with this creature into its owner's graveyard. You gain X life.";
        case 'mayDiscoverSelfToughness':
          return 'Discover X, where X is its toughness.';
        case 'drawPerOtherControlledSubtype': {
          const sub = effect.subtype ?? 'Dinosaur';
          return `Draw a card for each other ${sub} you control.`;
        }
        case 'nextSpellOfChosenTypeFlashThisTurn':
          return 'The next spell of the chosen type you cast this turn can be cast as though it had flash.';
        case 'pumpSelfPerControlledLand': {
          const pd = formatSigned(effect.powerDelta ?? 1);
          const td = formatSigned(effect.toughnessDelta ?? 1);
          return `It gets ${pd}/${td} until end of turn for each land you control.`;
        }
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: WAVE22_HAND_TARGETS,
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
    listings: { targetCount: true },
  }),
] as const;
